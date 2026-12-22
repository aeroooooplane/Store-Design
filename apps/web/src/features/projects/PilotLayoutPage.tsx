import { useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  MARKET_LABELS,
  PLAN_STRATEGY_LABELS,
  RENDER_SIZE,
  SHOP_TYPE_LABELS,
  deliveryFileNames,
  deliveryLegend,
  mToMm,
  planLayout,
  polygonArea,
  rectangleSpace,
  safeFileName,
  storeTitle,
} from '@store/shared'
import type { Asset, GeneratedStrategy, PlannerCatalog, Project } from '@store/shared'
import { CommitInput } from '../../components/CommitInput.tsx'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { Viewer3D } from '../viewer3d/Viewer3D.tsx'
import type { Viewer3DHandle } from '../viewer3d/Viewer3D.tsx'
import { exportPlan, standaloneSvg } from '../workbench/plan-export.ts'
import { PlanView } from '../workbench/PlanView.tsx'
import { plannerCatalog } from '../../../../api/src/modules/layouts/selection.ts'
import { ModelPicker } from '../workbench/ModelPicker.tsx'
import { useCatalog } from '../workbench/api.ts'
import { PilotAssetPreview } from './PilotAssetPreview.tsx'
import { PilotDisplay } from './PilotDisplay.tsx'
import { useProject } from './queries.ts'
import './pilot-layout.css'

const strategies = ['max', 'area', 'min'] as const
const emptyAssets: Asset[] = []

// Simple solid geometry for the trial. These entries refer to no resource-library file.
const sampleCatalog: PlannerCatalog = {
  island: [
    {
      id: 'asset-1',
      name: '示例中岛桌',
      function: 'island_table',
      footprint: { w: 1.6, d: 0.8, h: 0.9 },
      front: '+Z',
    },
  ],
  cashier: [
    {
      id: 'asset-2',
      name: '示例收银台',
      function: 'cashier',
      footprint: { w: 1.2, d: 0.65, h: 1 },
      front: '+Z',
    },
  ],
  cabinet: [
    {
      id: 'asset-3',
      name: '示例配件柜',
      function: 'accessory_cabinet',
      footprint: { w: 1.2, d: 0.42, h: 2.1 },
      front: '+Z',
    },
  ],
  sideCabinet: [
    {
      id: 'asset-4',
      name: '示例边柜',
      function: 'side_cabinet',
      footprint: { w: 1.2, d: 0.5, h: 1.3 },
      front: '+Z',
    },
  ],
}

function csvText(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}

function downloadFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function PilotLayoutPage() {
  const { projectId = '' } = useParams()
  const project = useProject(projectId)

  return (
    <main className="page pilot-layout">
      <ErrorMessage error={project.error} />
      {project.data?.deletedAt ? (
        <p className="notice">项目在回收站中，恢复后可试排。</p>
      ) : project.data ? (
        <PilotLayout key={project.data.id} project={project.data} />
      ) : !project.error ? (
        <p className="notice" role="status">
          正在载入项目…
        </p>
      ) : null}
    </main>
  )
}

function PilotLayout({ project }: { project: Project }) {
  const [dimensions, setDimensions] = useState({ width: 10, depth: 8, height: 3.2 })
  const [space, setSpace] = useState(() => rectangleSpace(10, 8, 3.2))
  const [strategy, setStrategy] = useState<GeneratedStrategy>('area')
  const [view, setView] = useState<'plan' | '3d'>('plan')
  const [ready, setReady] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [pdfs, setPdfs] = useState<{ full: Blob; show: Blob } | null>(null)
  const [renderError, setRenderError] = useState<unknown>(null)
  const plan = useRef<SVGSVGElement>(null)
  const viewer = useRef<Viewer3DHandle>(null)
  const library = useCatalog()
  const models = library.data ?? emptyAssets
  const assets = useMemo(() => new Map(models.map((a) => [a.id, a])), [models])
  const catalog = useMemo(
    () => (models.length ? plannerCatalog(models, project.siStyle) : sampleCatalog),
    [models, project.siStyle],
  )
  const [showLibrary, setShowLibrary] = useState(false)
  const [showDisplay, setShowDisplay] = useState(false)
  const [preview, setPreview] = useState<Asset | null>(null)
  const candidate = useMemo(
    () => planLayout({ space, shopType: project.shopType, strategy, catalog }),
    [space, project.shopType, strategy, catalog],
  )
  const legend = deliveryLegend(candidate.layout.items, assets, project.market)
  const flagged = new Set(candidate.issues.flatMap((issue) => issue.itemIds ?? []))
  const filename = safeFileName(project.name + ' 试排 ' + PLAN_STRATEGY_LABELS[strategy])

  const names = deliveryFileNames(project.name)

  async function displayPlan() {
    const drawing = plan.current
    if (!drawing) throw new Error('平面图暂时无法导出。')
    const { x, y, width, height } = drawing.viewBox.baseVal
    const { png } = await exportPlan(drawing, 1800)
    return {
      image: {
        data: 'data:image/png;base64,' + png,
        width: 1800,
        height: Math.round((1800 * height) / width),
      },
      box: { x, y, width, height },
    }
  }

  async function generatePdfs() {
    const scene = viewer.current
    const drawing = plan.current
    if (!scene || !drawing) return
    setRenderError(null)
    setPdfs(null)
    setRendering(true)
    try {
      const { width, height } = RENDER_SIZE
      const [{ png }, renders, { exportDeliveryPdfs }] = await Promise.all([
        exportPlan(drawing),
        scene.renderViews([scene.currentView()], width, height, 'material'),
        import('./pilot-delivery.ts'),
      ])
      const prefix = 'data:image/png;base64,'
      const render = renders[0]
      if (!render?.startsWith(prefix)) throw new Error('三维视图暂时无法导出。')
      const decode = (value: string) => Uint8Array.from(atob(value), (byte) => byte.charCodeAt(0))
      const generated = await exportDeliveryPdfs({
        title: storeTitle(project.name),
        subtitle: [
          SHOP_TYPE_LABELS[project.shopType],
          MARKET_LABELS[project.market],
          project.siStyle,
        ].join(' · '),
        date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(),
        plan: decode(png),
        legend: legend.entries,
        facts: [
          '套内面积 ' + polygonArea(space.boundary).toFixed(2) + ' ㎡',
          '层高 ' + space.height.toFixed(2) + ' m',
          '排布策略 ' + PLAN_STRATEGY_LABELS[strategy],
        ],
        notes: candidate.notes,
        views: [{ no: 1, name: '当前材质视角', material: decode(render.slice(prefix.length)) }],
      })
      setPdfs(generated)
    } catch (error) {
      setRenderError(error)
    } finally {
      setRendering(false)
    }
  }

  async function renderCurrentView() {
    if (!viewer.current) return
    setRenderError(null)
    setRendering(true)
    try {
      const { width, height } = RENDER_SIZE
      const [url] = await viewer.current.renderViews(
        [viewer.current.currentView()],
        width,
        height,
        'material',
      )
      const prefix = 'data:image/png;base64,'
      if (!url?.startsWith(prefix)) throw new Error('三维视图暂时无法导出。')
      const png = Uint8Array.from(atob(url.slice(prefix.length)), (byte) => byte.charCodeAt(0))
      downloadFile(new Blob([png], { type: 'image/png' }), filename + '.png')
    } catch (error) {
      setRenderError(error)
    } finally {
      setRendering(false)
    }
  }

  function downloadMaterials() {
    const rows = legend.entries.map(({ no, name, size, count }) =>
      [no, csvText(name), mToMm(size.w), mToMm(size.d), mToMm(size.h), count].join(','),
    )
    downloadFile(
      new Blob(['\ufeff' + ['编号,道具,宽(mm),深(mm),高(mm),数量', ...rows].join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
      filename + ' 物料.csv',
    )
  }

  return (
    <>
      <header className="page-header">
        <div>
          <h1>方案试排</h1>
          <p>
            {project.name} · {SHOP_TYPE_LABELS[project.shopType]}
          </p>
        </div>
        <Link to={'/projects/' + project.id}>返回项目</Link>
      </header>
      <p className="notice">
        仅使用虚构铺位验收。试排在浏览器内运行，离开前可下载平面图、三维图和物料清单。
      </p>
      <ErrorMessage error={library.error} />
      {models.length > 0 && (
        <section aria-label="正式模型库" className="wb-card">
          <button
            type="button"
            aria-expanded={showLibrary}
            onClick={() => {
              setShowLibrary(!showLibrary)
              setPreview(null)
            }}
          >
            {showLibrary ? '收起正式模型库' : '浏览正式模型库'}
          </button>
          {showLibrary && (
            <>
              <p className="hint">按项目市场和 SI 查看可摆放模型，选择一款打开三维预览。</p>
              <ModelPicker
                assets={models}
                siStyle={project.siStyle}
                market={project.market}
                onPick={setPreview}
              />
              {preview && <PilotAssetPreview asset={preview} project={project} />}
            </>
          )}
        </section>
      )}
      <form
        className="create-form pilot-layout-form"
        aria-label="矩形铺位尺寸"
        onSubmit={(event) => {
          event.preventDefault()
          setPdfs(null)
          setSpace(rectangleSpace(dimensions.width, dimensions.depth, dimensions.height))
        }}
      >
        {(
          [
            ['width', '面宽（米）', 3, 30],
            ['depth', '进深（米）', 3, 30],
            ['height', '层高（米）', 1.5, 10],
          ] as const
        ).map(([key, label, min, max]) => (
          <label key={key}>
            {label}
            <CommitInput
              min={min}
              max={max}
              step={0.01}
              required
              value={Number.isFinite(dimensions[key]) ? dimensions[key] : ''}
              onCommit={(value) =>
                setDimensions((current) => ({ ...current, [key]: Number(value) }))
              }
            />
          </label>
        ))}
        <button className="primary" type="submit">
          生成方案
        </button>
      </form>

      <div className="pilot-layout-tools">
        <label>
          排布策略
          <select
            value={strategy}
            onChange={(event) => {
              setPdfs(null)
              setStrategy(event.target.value as GeneratedStrategy)
            }}
          >
            {strategies.map((option) => (
              <option key={option} value={option}>
                {PLAN_STRATEGY_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>查看方案</legend>
          <button
            type="button"
            aria-pressed={view === 'plan'}
            onClick={() => {
              setReady(false)
              setView('plan')
            }}
          >
            平面图
          </button>
          <button type="button" aria-pressed={view === '3d'} onClick={() => setView('3d')}>
            三维图
          </button>
        </fieldset>
        {view === 'plan' ? (
          <button
            type="button"
            onClick={() => {
              if (plan.current)
                downloadFile(
                  new Blob([standaloneSvg(plan.current, 1800)], { type: 'image/svg+xml' }),
                  filename + '.svg',
                )
            }}
          >
            下载平面图
          </button>
        ) : (
          <button
            type="button"
            disabled={!ready || rendering}
            onClick={() => void renderCurrentView()}
          >
            {rendering ? '正在出图…' : '下载当前三维图'}
          </button>
        )}
        {view === '3d' && (
          <button type="button" disabled={!ready || rendering} onClick={() => void generatePdfs()}>
            生成双 PDF
          </button>
        )}
        {models.length > 0 && (
          <button
            type="button"
            aria-expanded={showDisplay}
            onClick={() => setShowDisplay(!showDisplay)}
          >
            {showDisplay ? '收起展陈方案' : '展开展陈方案'}
          </button>
        )}
        <button type="button" disabled={!legend.entries.length} onClick={downloadMaterials}>
          下载物料清单
        </button>
      </div>
      {pdfs && (
        <div className="pilot-layout-tools" role="group" aria-label="下载交付 PDF">
          <button type="button" onClick={() => downloadFile(pdfs.full, names.full)}>
            下载完整版 PDF
          </button>
          <button type="button" onClick={() => downloadFile(pdfs.show, names.show)}>
            下载展示版 PDF
          </button>
        </div>
      )}
      <ErrorMessage error={renderError} />
      {view === '3d' && (
        <div aria-hidden="true" style={{ position: 'fixed', top: 0, left: -10000, width: 960 }}>
          <PlanView
            market={project.market}
            svgRef={plan}
            title="交付平面图"
            space={space}
            shopType={project.shopType}
            layout={candidate.layout}
            issues={candidate.issues}
            assets={assets}
            numbers={legend.numbers}
          />
        </div>
      )}

      <section className="pilot-layout-drawing" aria-label="方案图">
        {view === 'plan' ? (
          <PlanView
            market={project.market}
            svgRef={plan}
            title="试排平面图"
            space={space}
            shopType={project.shopType}
            layout={candidate.layout}
            issues={candidate.issues}
            assets={assets}
            numbers={legend.numbers}
          />
        ) : (
          <Viewer3D
            ref={viewer}
            title="试排三维图"
            space={space}
            shopType={project.shopType}
            layout={candidate.layout}
            assets={assets}
            look="material"
            siStyle={project.siStyle}
            market={project.market}
            selectedId={null}
            flaggedIds={flagged}
            onSelect={() => undefined}
            onReady={() => setReady(true)}
          />
        )}
      </section>
      {showDisplay && (
        <PilotDisplay
          key={space.boundary.flat().join(',') + ':' + strategy}
          project={project}
          space={space}
          layout={candidate.layout}
          catalog={assets}
          plan={displayPlan}
          strategy={strategy}
          download={downloadFile}
        />
      )}
      {candidate.issues.length > 0 && (
        <ul className="notice" aria-label="排布检查">
          {candidate.issues.map((issue, index) => (
            <li key={index}>{issue.message}</li>
          ))}
        </ul>
      )}
      {!legend.entries.length && (
        <p className="notice">当前尺寸下没有可摆放的道具，可调整尺寸或更换策略。</p>
      )}
      {legend.entries.length > 0 && (
        <table className="projects" aria-label="物料清单">
          <thead>
            <tr>
              <th>编号</th>
              <th>道具</th>
              <th>数量</th>
            </tr>
          </thead>
          <tbody>
            {legend.entries.map((item) => (
              <tr key={item.no}>
                <td>{item.no}</td>
                <td>{item.name}</td>
                <td>{item.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
