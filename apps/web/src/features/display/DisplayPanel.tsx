import { innerPictureEdition } from '@store/shared'
import { useCallback, useMemo, useState } from 'react'
import { MARKET_LABELS } from '@store/shared'
import type {
  Asset,
  DesignNode,
  DisplayEdits,
  Layout,
  NodeDisplayExportRequest,
  Project,
  Space,
} from '@store/shared'
import { DisplaySettings } from './DisplaySettings.tsx'
import { DisplayCanvas } from './DisplayCanvas.tsx'
import './display-workspace.css'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { PlanView } from '../workbench/PlanView.tsx'
import { MarkedPicture } from './MarkedPicture.tsx'
import { PptViewsSelect } from './PptViewsSelect.tsx'
import { usePptViews } from './pptViews.ts'
import { useQueryClient } from '@tanstack/react-query'
import { isFullWorkbench } from '../../api/deployment.ts'
import { useCameras, useRenders } from '../workbench/api.ts'
import { tableShots } from './table3d/shots.ts'
import { displayKeys } from './queries.ts'
import { SlotTable } from './SlotTable.tsx'
import {
  useDisplayRules,
  useExportNodeDisplay,
  useNodeDisplay,
  useSaveNodeDisplay,
} from './queries.ts'

const NO_NUMBERS: Readonly<Record<string, number>> = {}

interface DisplayPanelProps {
  project: Project
  node: DesignNode
  space: Space
  layout: Layout
  assets: ReadonlyMap<string, Asset>
  /** The clean plan drawn for the PPT (no legend numbers), with the area it shows. */
  exportPlan: () => Promise<NodeDisplayExportRequest>
  region?: 'canvas' | 'sidebar'
  selectedId?: string | null
  onSelect?: (id: string) => void
  cameraId?: string | null
  onCameraId?: (id: string) => void
}

const sizeText = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`

/**
 * 展陈 tab of a render node: the island and side tables of the layout numbered by the guide,
 * their labels on the plan and on the renders (worked out from the views), what each slot holds
 * (editable), and the PPT and checklist export.
 */
export function DisplayPanel({
  project,
  node,
  space,
  layout,
  assets,
  exportPlan,
  region = 'canvas',
  selectedId,
  onSelect,
  cameraId,
  onCameraId,
}: DisplayPanelProps) {
  const display = useNodeDisplay(node.id)
  const rules = useDisplayRules(display.data?.ruleVersion ?? undefined)
  const save = useSaveNodeDisplay(node.id)
  const exporting = useExportNodeDisplay(node.id)
  const client = useQueryClient()
  const cameras = useCameras(node.id, isFullWorkbench)
  const renders = useRenders(node.id)
  const [pptViews, setPptViews] = usePptViews()
  const [drawing, setDrawing] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [viewBox, setViewBox] = useState<{
    x: number
    y: number
    width: number
    height: number
  } | null>(null)
  // The drawing's viewBox (plan metres) places the labels over it.
  const planRef = useCallback((svg: SVGSVGElement | null) => {
    const box = svg?.viewBox.baseVal
    if (!box) return
    setViewBox((old) =>
      old &&
      old.x === box.x &&
      old.y === box.y &&
      old.width === box.width &&
      old.height === box.height
        ? old
        : { x: box.x, y: box.y, width: box.width, height: box.height },
    )
  }, [])

  const data = display.data
  const planMarks = useMemo(
    () =>
      viewBox && data
        ? data.tables.map((t) => ({
            id: t.sourceId,
            label: t.label,
            x: (t.plan.cx - viewBox.x) / viewBox.width,
            y: (t.plan.cz - viewBox.y) / viewBox.height,
            tone: t.kind,
          }))
        : [],
    [data, viewBox],
  )

  if (display.error || rules.error) return <ErrorMessage error={display.error ?? rules.error} />
  if (!data || !rules.data) return <p className="notice">正在载入展陈方案…</p>
  if (!data.tables.length) {
    return <p className="notice">这个方案里没有中岛桌或带托盘的边桌，不需要展陈方案。</p>
  }

  const shown =
    data.views.find((v) => v.cameraId === (cameraId ?? data.overviewCameraId)) ?? data.views[0]
  const edit = (edits: DisplayEdits) => save.mutate(edits)
  // The PPT shows the renders: wait for them rather than print empty frames.
  const rendered = data.views.some((v) => v.imageUrl)

  async function makePpt() {
    if (!data || !rules.data) return
    setError(null)
    setDrawing(true)
    try {
      const plan = await exportPlan()
      // The server has no WebGL: the 3D views are drawn here and sent along.
      const tables3d =
        pptViews === 'plan'
          ? []
          : await tableShots(data.tables, {
              rules: rules.data.rules,
              photos: rules.data.photos,
              si: node.siStyle ?? project.siStyle,
              end: data.edits.landscapeEnd,
              innerVersion: innerPictureEdition(
                rules.data.rules,
                node.siStyle ?? project.siStyle,
                data.edits.moduleScheme,
              ),
            })
      const options = { ...plan, views: pptViews, tables3d }
      if (isFullWorkbench) {
        const { archiveDisplay } = await import('../workbench/boldsite-delivery.ts')
        await archiveDisplay(
          { project, node, space, cameras: cameras.data ?? [], images: renders.data?.images ?? [] },
          { data, rules: rules.data, options },
        )
        await client.invalidateQueries({ queryKey: displayKeys.node(node.id) })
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

  const currentSelected = data.tables.some((t) => t.sourceId === selectedId)
    ? selectedId
    : data.tables[0]?.sourceId
  if (region === 'sidebar')
    return (
      <div className="display-node-sidebar">
        <ErrorMessage error={error ?? save.error ?? exporting.error} />
        <DisplaySettings
          view={rules.data}
          edits={data.edits}
          onChange={edit}
          onVersion={(ruleVersion) => edit({ ...data.edits, ruleVersion })}
          disabled={save.isPending || exporting.isPending || drawing}
        >
          <dl className="display-project-meta">
            <div>
              <dt>市场</dt>
              <dd>{MARKET_LABELS[project.market]}</dd>
            </div>
            <div>
              <dt>SI 版本</dt>
              <dd>{node.siStyle ?? project.siStyle}</dd>
            </div>
          </dl>
          <label>
            效果图视角
            <select
              aria-label="展陈效果图视角"
              value={shown?.cameraId ?? ''}
              onChange={(e) => onCameraId?.(e.target.value)}
            >
              {data.views.map((v) => (
                <option key={v.cameraId} value={v.cameraId}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        </DisplaySettings>
        <SlotTable
          compact
          rules={rules.data.rules}
          photos={rules.data.photos}
          si={node.siStyle ?? project.siStyle}
          tables={data.tables}
          selectedId={currentSelected}
          onSelect={onSelect}
          edits={data.edits}
          onChange={edit}
          disabled={save.isPending || drawing || exporting.isPending}
        />
        <section className="wb-card display-node-export" aria-label="展陈导出">
          <PptViewsSelect
            value={pptViews}
            onChange={setPptViews}
            disabled={drawing || exporting.isPending}
          />
          <button
            type="button"
            className="primary"
            onClick={() => void makePpt()}
            disabled={drawing || exporting.isPending || save.isPending || !rendered}
            title={rendered ? undefined : '渲染完成后才能生成'}
          >
            {drawing || exporting.isPending ? '正在生成…' : '生成展陈 PPT'}
          </button>
          {data.exports.length > 0 && (
            <details className="display-extra">
              <summary>历史文件（{data.exports.length}）</summary>
              <ol className="display-exports">
                {data.exports.map((e) => (
                  <li key={e.createdAt}>
                    <span>
                      {new Date(e.createdAt).toLocaleString('zh-CN', { hour12: false })} ·{' '}
                      {e.ruleVersion}
                    </span>
                    <a className="button" href={e.pptx.url} download={e.pptx.name}>
                      下载 PPT
                    </a>
                    <a href={e.xlsx.url} download={e.xlsx.name}>
                      展陈清单（{sizeText(e.xlsx.bytes)}）
                    </a>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      </div>
    )
  return (
    <DisplayCanvas
      embedded
      title={node.name}
      hasPicture={!!shown?.imageUrl}
      plan={
        <div
          className="plan-marks"
          style={
            viewBox
              ? {
                  width: `min(100cqw, ${(100 * viewBox.width) / viewBox.height}cqh)`,
                  aspectRatio: String(viewBox.width / viewBox.height),
                }
              : undefined
          }
        >
          <PlanView
            svgRef={planRef}
            space={space}
            shopType={space.shopType ?? project.shopType}
            layout={layout}
            assets={assets}
            numbers={NO_NUMBERS}
            title={node.name + ' 展陈平面'}
          />
          {planMarks.map((m) => (
            <button
              type="button"
              key={m.id}
              className={
                'picture-mark' +
                (m.tone === 'side' ? ' side' : '') +
                (currentSelected === m.id ? ' selected' : '')
              }
              style={{ left: m.x * 100 + '%', top: m.y * 100 + '%' }}
              aria-label={'选择' + m.label + '桌'}
              aria-pressed={currentSelected === m.id}
              onClick={() => onSelect?.(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      }
      picture={
        shown?.imageUrl ? (
          <MarkedPicture
            fit="cover"
            src={shown.imageUrl}
            alt={shown.name + ' 展陈效果图'}
            marks={Object.entries(shown.marks).map(([label, m]) => ({
              id: data.tables.find((t) => t.label === label)?.sourceId ?? label,
              label,
              x: m.x,
              y: m.y,
            }))}
            selectedId={currentSelected}
            onSelect={onSelect}
          />
        ) : (
          <p className="notice">这个视角还没有渲染图，请切回三维查看或渲染图完成渲染。</p>
        )
      }
    />
  )
}
