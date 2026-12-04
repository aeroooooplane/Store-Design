import { innerPictureEdition } from '@store/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  ENTRANCE_SIDES,
  ENTRANCE_SIDE_LABELS,
  MARKETS,
  MARKET_LABELS,
  SI_STYLES,
  planTaskTables,
} from '@store/shared'
import type {
  DisplayEdits,
  DisplayRulesView,
  DisplayTask,
  DisplayTaskState,
  TaskTable,
  VectorContent,
} from '@store/shared'
import { DisplayCanvas } from './DisplayCanvas.tsx'
import { DisplaySettings } from './DisplaySettings.tsx'
import './display-workspace.css'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { isFullWorkbench } from '../../api/deployment.ts'

import {
  canvasToPng,
  extractVector,
  openPdf,
  renderPage,
  renderThumbnail,
} from '../recognition/pdf-extract.ts'
import { MarkedPicture } from './MarkedPicture.tsx'
import { PptViewsSelect } from './PptViewsSelect.tsx'
import { usePptViews } from './pptViews.ts'
import { tableShots } from './table3d/shots.ts'
import type { PictureMark } from './MarkedPicture.tsx'
import { SlotTable } from './SlotTable.tsx'
import {
  displayKeys,
  displayRuleQuery,
  useDetectTables,
  useDisplayRules,
  useDisplayTask,
  useExportDisplayTask,
  useUpdateDisplayTask,
  useUploadTaskPicture,
} from './queries.ts'
import { guessPages, guessRoles, pictureType } from './sources.ts'

interface PdfSource {
  name: string
  doc: PDFDocumentProxy
  thumbnails: string[]
  plan: number | null
  render: number | null
}

interface ImageSource {
  plan: File | null
  render: File | null
  files: File[]
}

type Tool = 'island' | 'side' | null

const sizeText = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`

/** A display task (workflow 2): upload the plan and render, check the tables, export the PPT. */
export function DisplayTaskPage() {
  const { taskId = '' } = useParams()
  const task = useDisplayTask(taskId)
  const rules = useDisplayRules(task.data?.state.edits.ruleVersion)
  if (task.error || rules.error) {
    return (
      <main className="page">
        <ErrorMessage error={task.error ?? rules.error} />
        <Link to="/display">返回展陈列表</Link>
      </main>
    )
  }
  if (!task.data || !rules.data) {
    return (
      <main className="page">
        <p className="notice">正在载入…</p>
      </main>
    )
  }
  return <TaskEditor key={task.data.id} task={task.data} rulesView={rules.data} />
}

interface TaskEditorProps {
  task: DisplayTask
  rulesView: DisplayRulesView
}

function TaskEditor({ task, rulesView }: TaskEditorProps) {
  const { rules, photos } = rulesView
  const client = useQueryClient()
  const update = useUpdateDisplayTask(task.id)
  const upload = useUploadTaskPicture(task.id)
  const detect = useDetectTables(task.id)
  const exporting = useExportDisplayTask(task.id)
  const [pptViews, setPptViews] = usePptViews()
  const [drawing, setDrawing] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const [pdf, setPdf] = useState<PdfSource | null>(null)
  const [images, setImages] = useState<ImageSource | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [draft, setDraft] = useState<DisplayTaskState>(task.state)
  const [dirty, setDirty] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>(null)

  // A saved or re-detected task replaces the draft unless the user has unsaved changes.
  const revision = task.revision
  const saved = useRef(revision)
  useEffect(() => {
    if (saved.current === revision) return
    saved.current = revision
    if (!dirty) setDraft(task.state)
  }, [revision, dirty, task.state])

  const tables = useMemo(
    () =>
      planTaskTables(rules, {
        market: task.market,
        siStyle: task.siStyle,
        plan: task.plan,
        state: draft,
      }),
    [rules, task.market, task.siStyle, task.plan, draft],
  )
  const labelOf = useMemo(() => new Map(tables.map((t) => [t.sourceId, t.label])), [tables])
  const change = (next: DisplayTaskState) => {
    setDraft(next)
    setDirty(true)
  }
  const setTables = (list: TaskTable[]) => change({ ...draft, tables: list })
  const setEdits = (edits: DisplayEdits) => change({ ...draft, edits })
  const moveTable = (id: string, patch: Partial<TaskTable>) =>
    setTables(draft.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)))

  async function selectVersion(ruleVersion: string) {
    setBusy('正在切换展陈版本…')
    setError(null)
    try {
      await client.fetchQuery(displayRuleQuery(ruleVersion))
      const next = await update.mutateAsync({
        state: { ...draft, edits: { ...draft.edits, ruleVersion } },
      })
      setDraft(next.state)
      setDirty(false)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(null)
    }
  }

  async function saveDraft() {
    if (!dirty) return task
    const savedTask = await update.mutateAsync({ state: draft })
    setDirty(false)
    return savedTask
  }

  async function choose(files: FileList | null) {
    if (!files?.length) return
    setError(null)
    const list = [...files]
    const pdfFile = list.find((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')
    try {
      if (pdfFile) {
        setBusy('正在读取 PDF…')
        const doc = await openPdf(await pdfFile.arrayBuffer())
        const guess = await guessPages(doc)
        const thumbnails: string[] = []
        for (let n = 1; n <= Math.min(doc.numPages, 40); n++) {
          thumbnails.push((await renderThumbnail(doc, n)).toDataURL('image/png'))
        }
        setPdf({ name: pdfFile.name, doc, thumbnails, plan: guess.plan, render: guess.render })
        setImages(null)
      } else {
        const pictures = list.filter((f) => pictureType(f))
        if (!pictures.length) throw new Error('请选择 PDF，或 PNG / JPG 图片')
        const roles = guessRoles(pictures)
        setImages({ ...roles, files: pictures })
        setPdf(null)
      }
    } catch (caught) {
      setError(caught)
    } finally {
      setBusy(null)
    }
  }

  /** Uploads the chosen pages and runs detection when the backend supports it. */
  async function recognise() {
    setError(null)
    if (
      (pdf || images?.plan) &&
      task.plan &&
      draft.tables.length &&
      !window.confirm('更换平面图会清除原有桌位标注，是否继续？')
    )
      return
    try {
      const uploadPicture = async (input: Parameters<typeof upload.mutateAsync>[0]) => {
        const updated = await upload.mutateAsync(input)
        if (isFullWorkbench) {
          setDraft(updated.state)
          setDirty(false)
        }
      }
      let vector: VectorContent | undefined
      if (pdf) {
        if (!pdf.plan) throw new Error('请在缩略图中选出平面图页')
        setBusy('正在上传平面图…')
        const planCanvas = await renderPage(pdf.doc, pdf.plan)
        vector = await extractVector(pdf.doc, pdf.plan)
        await uploadPicture({
          which: 'plan',
          blob: await canvasToPng(planCanvas),
          contentType: 'image/png',
          originalName: pdf.name,
          page: pdf.plan,
        })

        if (pdf.render) {
          setBusy('正在上传效果图…')
          const renderCanvas = await renderPage(pdf.doc, pdf.render, 2000)
          await uploadPicture({
            which: 'render',
            blob: await canvasToPng(renderCanvas),
            contentType: 'image/png',
            originalName: pdf.name,
            page: pdf.render,
          })
        }
      } else if (images?.plan) {
        for (const which of ['plan', 'render'] as const) {
          const file = images[which]
          const type = file ? pictureType(file) : null
          if (!file || !type) continue
          setBusy(which === 'plan' ? '正在上传平面图…' : '正在上传效果图…')
          await uploadPicture({
            which,
            blob: file,
            contentType: type,
            originalName: file.name,
          })
        }
      } else if (!task.plan) {
        throw new Error('请先选择门店图纸 PDF，或平面图与效果图')
      }
      if (isFullWorkbench && images) {
        setPdf(null)
        setImages(null)
        setSelected(null)
        setTool(null)
        return
      }
      setBusy('正在识别中岛桌与边桌…')
      const next = await detect.mutateAsync({
        ...(vector ? { vector } : {}),
        useModel: !isFullWorkbench,
      })
      setDraft(next.state)
      setDirty(false)
      setSelected(null)
      setTool(null)
      if (isFullWorkbench) {
        setPdf(null)
        setImages(null)
      }
    } catch (caught) {
      setError(caught)
    } finally {
      setBusy(null)
    }
  }

  async function makePpt() {
    setError(null)
    try {
      const savedTask = await saveDraft()
      setDrawing(true)
      const tables3d =
        pptViews === 'plan'
          ? []
          : await tableShots(tables, {
              rules,
              photos,
              si: task.siStyle,
              end: draft.edits.landscapeEnd,
              innerVersion: innerPictureEdition(rules, task.siStyle, draft.edits.moduleScheme),
            })
      const options = { views: pptViews, tables3d }
      if (isFullWorkbench) {
        const { archiveDisplayTask } = await import('./boldsite-task-export.ts')
        await archiveDisplayTask(savedTask, rulesView, options)
        await Promise.all([
          client.invalidateQueries({ queryKey: displayKeys.task(task.id) }),
          client.invalidateQueries({ queryKey: displayKeys.tasks }),
        ])
      } else {
        setDrawing(false)
        await exporting.mutateAsync(options)
      }
    } catch (caught) {
      setError(caught)
    } finally {
      setDrawing(false)
    }
  }

  const planMarks: PictureMark[] = draft.tables.map((t) => ({
    id: t.id,
    label: labelOf.get(t.id) ?? '?',
    x: t.x,
    y: t.y,
    tone: t.kind,
  }))
  const renderMarks: PictureMark[] = draft.tables.flatMap((t) =>
    t.render
      ? [{ id: t.id, label: labelOf.get(t.id) ?? '?', x: t.render.x, y: t.render.y, tone: t.kind }]
      : [],
  )
  const working =
    busy !== null ||
    upload.isPending ||
    detect.isPending ||
    update.isPending ||
    drawing ||
    exporting.isPending
  const currentSelected = tables.some((t) => t.sourceId === selected)
    ? selected
    : (tables[0]?.sourceId ?? null)
  const selectedTable = draft.tables.find((t) => t.id === currentSelected)

  return (
    <main className="display-workspace" aria-label="独立展陈工作台">
      <aside className="wb-card display-drawings" aria-label="图纸操作">
        <div className="wb-tabs wb-tabs-main">
          <button type="button" aria-pressed="true">
            图纸
          </button>
        </div>
        <div className="display-drawings-content">
          <Link to="/display">返回展陈列表</Link>
          <section className="display-input" aria-label="输入文件">
            <div className="toolbar">
              <button type="button" onClick={() => fileInput.current?.click()} disabled={working}>
                选择文件
              </button>
              <button type="button" onClick={() => folderInput.current?.click()} disabled={working}>
                选择文件夹
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => void recognise()}
                disabled={working || (!pdf && !images && !task.plan)}
              >
                {busy ?? (isFullWorkbench && images ? '上传图纸' : '识别并校准')}
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,image/png,image/jpeg"
                multiple
                hidden
                onChange={(event) => {
                  void choose(event.target.files)
                  event.target.value = ''
                }}
              />
              <input
                ref={folderInput}
                type="file"
                multiple
                hidden
                {...{ webkitdirectory: '' }}
                onChange={(event) => {
                  void choose(event.target.files)
                  event.target.value = ''
                }}
              />
            </div>
            <button
              type="button"
              className="link-button"
              title="支持整套PDF（可在缩略图选页），或平面图与效果图两张图片；平面图需清晰。"
            >
              图纸说明
            </button>

            {pdf && (
              <>
                <p className="hint">
                  {pdf.name} · 共 {pdf.doc.numPages} 页。点击缩略图下方的按钮设为平面图或效果图。
                </p>
                <ol className="pdf-pages">
                  {pdf.thumbnails.map((src, i) => {
                    const n = i + 1
                    return (
                      <li
                        key={n}
                        className={
                          n === pdf.plan ? 'is-plan' : n === pdf.render ? 'is-render' : undefined
                        }
                      >
                        <img src={src} alt={`第 ${n} 页`} />
                        <span className="pdf-page-actions">
                          <span>第 {n} 页</span>
                          <button
                            type="button"
                            aria-pressed={n === pdf.plan}
                            onClick={() => setPdf({ ...pdf, plan: n })}
                          >
                            平面图
                          </button>
                          <button
                            type="button"
                            aria-pressed={n === pdf.render}
                            onClick={() => setPdf({ ...pdf, render: pdf.render === n ? null : n })}
                          >
                            效果图
                          </button>
                        </span>
                      </li>
                    )
                  })}
                </ol>
              </>
            )}
            {images && (
              <div className="display-fields">
                {(['plan', 'render'] as const).map((which) => (
                  <label key={which}>
                    <span>{which === 'plan' ? '平面图' : '效果图（可不选）'}</span>
                    <select
                      value={images[which]?.name ?? ''}
                      onChange={(event) =>
                        setImages({
                          ...images,
                          [which]: images.files.find((f) => f.name === event.target.value) ?? null,
                        })
                      }
                    >
                      <option value="">（无）</option>
                      {images.files.map((f) => (
                        <option key={f.name} value={f.name}>
                          {f.name}（{sizeText(f.size)}）
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            {task.plan && !pdf && !images && (
              <p className="hint">
                已上传平面图 {task.plan.originalName ?? ''}
                {task.plan.page ? ` 第 ${task.plan.page} 页` : ''}
                {task.render
                  ? `，效果图 ${task.render.originalName ?? ''}${task.render.page ? ` 第 ${task.render.page} 页` : ''}`
                  : '，未上传效果图'}
                。可点击“识别并校准”重新识别 PDF，或重新选择图纸。
              </p>
            )}
          </section>
          {task.plan && (
            <div className="display-source-pictures">
              {(['plan', 'render'] as const).map(
                (which) =>
                  task[which] && (
                    <figure key={which}>
                      <img
                        src={task[which].url}
                        alt={which === 'plan' ? '已选平面图' : '已选效果图'}
                      />
                      <figcaption title={task[which].originalName ?? ''}>
                        {which === 'plan' ? '平面图' : '效果图'}
                        {task[which].page ? ' · 第' + task[which].page + '页' : ''}
                      </figcaption>
                    </figure>
                  ),
              )}
            </div>
          )}
          <section className="display-calibration" aria-label="桌位校准">
            <label>
              主入口
              <select
                value={draft.entrance}
                disabled={working}
                onChange={(e) =>
                  change({ ...draft, entrance: e.target.value as DisplayTaskState['entrance'] })
                }
              >
                {ENTRANCE_SIDES.map((side) => (
                  <option key={side} value={side}>
                    图的{ENTRANCE_SIDE_LABELS[side]}
                  </option>
                ))}
              </select>
            </label>
            <div className="display-add-tables">
              {(['island', 'side'] as const).map((kind) => (
                <button
                  type="button"
                  key={kind}
                  aria-pressed={tool === kind}
                  disabled={working || !task.plan}
                  onClick={() => setTool(tool === kind ? null : kind)}
                >
                  添加{kind === 'island' ? '中岛桌' : '边桌'}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={working || !selectedTable}
              onClick={() => {
                setTables(draft.tables.filter((t) => t.id !== currentSelected))
                setSelected(null)
              }}
            >
              删除当前桌位
            </button>
            {tool && <p role="status">请在平面图上点击新增桌位的位置。</p>}
            {draft.detection && draft.detection.notes.length > 0 && (
              <details>
                <summary>识别核对提示（{draft.detection.notes.length}）</summary>
                <ul>
                  {draft.detection.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </div>
      </aside>
      <DisplayCanvas
        title={task.name}
        hasPicture={!!task.render}
        tools={
          <button
            type="button"
            disabled={!dirty || update.isPending || working}
            onClick={() => {
              void saveDraft().catch(setError)
            }}
          >
            {update.isPending ? '正在保存…' : dirty ? '保存展陈' : '已保存'}
          </button>
        }
        plan={
          task.plan ? (
            <MarkedPicture
              fit="contain"
              src={task.plan.url}
              alt="展陈平面图"
              marks={planMarks}
              selectedId={currentSelected}
              onSelect={setSelected}
              onMove={working ? undefined : (id, x, y) => moveTable(id, { x, y })}
              onPick={(x, y) => {
                if (working || !tool) return
                const id = 'm' + Date.now().toString(36)
                setTables([
                  ...draft.tables,
                  { id, kind: tool, x, y, w: 0, h: 0, render: null, label: null },
                ])
                setSelected(id)
                setTool(null)
              }}
              className={tool ? 'picking' : undefined}
            />
          ) : (
            <p className="notice">请先在左侧选择图纸。</p>
          )
        }
        picture={
          task.render ? (
            <MarkedPicture
              fit="cover"
              src={task.render.url}
              alt="展陈效果图"
              marks={renderMarks}
              selectedId={currentSelected}
              onSelect={setSelected}
              onMove={working ? undefined : (id, x, y) => moveTable(id, { render: { x, y } })}
              onPick={(x, y) => {
                if (!working && selectedTable && !selectedTable.render)
                  moveTable(selectedTable.id, { render: { x, y } })
              }}
            />
          ) : (
            <p className="notice">尚未上传效果图，可在左侧选择。没有效果图时仍可配置平面陈列。</p>
          )
        }
      />
      <aside className="display-right" aria-label="展陈设置与陈列">
        <ErrorMessage error={error ?? update.error ?? exporting.error} />
        <DisplaySettings
          view={rulesView}
          edits={draft.edits}
          onChange={setEdits}
          onVersion={(version) => void selectVersion(version)}
          disabled={working || update.isPending || exporting.isPending || drawing}
        >
          <div className="display-fields">
            <label>
              <span>门店名称</span>
              <input
                defaultValue={task.name}
                disabled={working}
                onBlur={(event) => {
                  const name = event.target.value.trim()
                  if (name && name !== task.name) update.mutate({ name })
                }}
              />
            </label>
            <label>
              <span>市场</span>
              <select
                value={task.market}
                disabled={working}
                onChange={(event) =>
                  update.mutate({ market: event.target.value as DisplayTask['market'] })
                }
              >
                {MARKETS.map((m) => (
                  <option key={m} value={m}>
                    {MARKET_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>SI 版本</span>
              <select
                value={task.siStyle}
                disabled={working}
                onChange={(event) =>
                  update.mutate({ siStyle: event.target.value as DisplayTask['siStyle'] })
                }
              >
                {SI_STYLES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
        </DisplaySettings>
        <SlotTable
          compact
          rules={rules}
          photos={photos}
          si={task.siStyle}
          tables={tables}
          selectedId={currentSelected}
          onSelect={setSelected}
          edits={draft.edits}
          onChange={setEdits}
          disabled={working || update.isPending || drawing}
        />
        <details className="wb-card display-export">
          <summary>导出与历史</summary>
          <section className="display-output" aria-label="输出结果">
            <div className="display-card-head">
              <h2>输出结果</h2>
              <span className="hint">{task.exports.length} 个 PPT</span>
              <PptViewsSelect
                value={pptViews}
                onChange={setPptViews}
                disabled={exporting.isPending}
              />
              <button
                type="button"
                className="primary"
                onClick={() => void makePpt()}
                disabled={drawing || exporting.isPending || working || !draft.tables.length}
              >
                {drawing || exporting.isPending ? '正在生成…' : '生成 PPT'}
              </button>
            </div>
            {task.exports.length === 0 ? (
              <p className="hint">生成后可下载可编辑的展陈方案 PPT 和展陈清单 Excel。</p>
            ) : (
              <ol className="display-exports">
                {task.exports.map((e) => (
                  <li key={e.createdAt}>
                    <span className="hint">
                      {new Date(e.createdAt).toLocaleString('zh-CN', { hour12: false })} · 规则{' '}
                      {e.ruleVersion}
                    </span>
                    <a className="button primary" href={e.pptx.url} download={e.pptx.name}>
                      下载 PPT
                    </a>
                    <a href={e.xlsx.url} download={e.xlsx.name}>
                      展陈清单 Excel（{sizeText(e.xlsx.bytes)}）
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </details>
      </aside>
    </main>
  )
}
