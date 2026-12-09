import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import {
  FacadeSchema,
  FACADE_PRESET_LABELS,
  FACADE_KIND_LABELS,
  facadeKind,
  isStraightFacade,
  exteriorFacadeSpan,
  openingPieces,
  reviewFacadeConfig,
  supportsFacade,
  facadeEdgeSize,
  facadeRun,
  facadeSpan,
  facadeWordmark,
  mToMm,
  mmToM,
  reviewFacade,
  roundM,
  suggestedFacadeEdge,
} from '@store/shared'
import type { Facade, FacadeKind, Market, ShopType, SiStyle, Space } from '@store/shared'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { useUpdateNodeSpace } from '../workbench/api.ts'
import { facadeColors, facadePieces } from './appearance.ts'
import type { FacadePreview } from './appearance.ts'
import { FacadeNumber, FacadeStyleFields } from './FacadeFields.tsx'
import { FacadeFormsEditor } from './FacadeFormsEditor.tsx'

export function FacadeCard({
  space,
  shop,
  siStyle,
  market,
  onEdit,
  disabled,
}: {
  space: Space
  shop: ShopType
  siStyle: SiStyle
  market: Market
  onEdit: () => void
  disabled: boolean
}) {
  const config =
    space.facade && supportsFacade(shop, facadeKind(space.facade)) ? space.facade : undefined
  const straight = config && isStraightFacade(config) ? config : undefined
  const reviewed = straight && reviewFacade(space, straight, siStyle, market)
  const other = config && !isStraightFacade(config) ? config : undefined
  const reviewedForm = other && reviewFacadeConfig(space, other, siStyle, market)
  return (
    <details className="space-info-card">
      <summary>门头</summary>
      <div className="facade-card-body">
        {reviewed && straight ? (
          <>
            <span>常规直边 · {FACADE_PRESET_LABELS[reviewed.preset]}</span>
            <small>
              总宽 {mToMm(reviewed.frame.width)} mm · 净高 {mToMm(straight.clearHeight)} mm
            </small>
            {reviewed.issues.length > 0 && <small>待复核 {reviewed.issues.length} 项</small>}
          </>
        ) : other ? (
          <>
            <span>
              {FACADE_KIND_LABELS[other.kind]} · {siStyle}
            </span>
            {other.kind === 'island_hanging' && siStyle === 'SI1.0' ? (
              <small>手填预览 · 待复核</small>
            ) : reviewedForm?.issues.length ? (
              <small>待复核 {reviewedForm.issues.length} 项</small>
            ) : null}
            {!reviewedForm && <small>需要重新定位</small>}
            {reviewedForm?.clearance !== undefined && (
              <small>字标净空 {mToMm(reviewedForm.clearance)} mm</small>
            )}
          </>
        ) : (
          <small>{straight ? '需要重新定位到直边' : '尚未设置'}</small>
        )}
        <button type="button" onClick={onEdit} disabled={disabled}>
          设置门头
        </button>
      </div>
    </details>
  )
}

type Dimensions = Record<
  | 'offset'
  | 'width'
  | 'openingWidth'
  | 'clearHeight'
  | 'fasciaHeight'
  | 'screenInset'
  | 'screenWidth',
  string
>
type Settings = Pick<Facade, 'si1' | 'si2' | 'logoHeight'>

function initialDraft(space: Space) {
  const facade = space.facade && isStraightFacade(space.facade) ? space.facade : undefined
  const run = facade && facadeRun(space.boundary, facade)
  const edge = run ? run.edge : suggestedFacadeEdge(space)
  const info = facadeEdgeSize(space, edge)
  const mm = (value: number) => String(mToMm(value))
  return {
    edge,
    dims: {
      offset: mm(run ? run.offset : 0),
      width: mm(run ? run.width : info.length),
      openingWidth: mm(facade?.openingWidth ?? info.openingWidth),
      fasciaHeight: mm(facade?.fasciaHeight ?? 0.6),
      clearHeight: mm(facade?.clearHeight ?? Math.max(0.1, space.height - 0.6)),
      screenInset: mm(facade?.screenInset ?? 0.05),
      screenWidth: facade?.screenWidth === undefined ? '' : mm(facade.screenWidth),
    },
    settings: {
      ...(facade?.si1 ? { si1: facade.si1 } : {}),
      ...(facade?.si2 ? { si2: facade.si2 } : {}),
      ...(facade?.logoHeight === undefined ? {} : { logoHeight: facade.logoHeight }),
    },
  }
}

function parseFacade(space: Space, edge: number, dims: Dimensions, settings: Settings) {
  const metres = (key: keyof Dimensions) => (dims[key] === '' ? NaN : mmToM(Number(dims[key])))
  const span = facadeSpan(space.boundary, edge, metres('offset'), metres('width'))
  if (!span) return { error: '门头起点和总宽必须落在同一条直边上。' }
  const parsed = FacadeSchema.safeParse({
    ...span,
    ...(settings.logoHeight === undefined ? {} : { logoHeight: settings.logoHeight }),
    ...(settings.si1?.grade || settings.si1?.preset ? { si1: settings.si1 } : {}),
    ...(settings.si2?.grade || settings.si2?.preset ? { si2: settings.si2 } : {}),
    openingWidth: metres('openingWidth'),
    clearHeight: metres('clearHeight'),
    fasciaHeight: metres('fasciaHeight'),
    screenInset: metres('screenInset'),
    ...(dims.screenWidth === '' ? {} : { screenWidth: metres('screenWidth') }),
  })
  if (!parsed.success)
    return {
      error: '检查尺寸。入口净宽和净高至少 100 mm，面高和填写的屏宽至少 50 mm，内退为 0–2000 mm。',
    }
  if (parsed.data.openingWidth > metres('width')) return { error: '入口净宽不能超过门头总宽。' }
  return { facade: parsed.data }
}

function FacadePlan({ space, facade }: { space: Space; facade?: Facade | undefined }) {
  const xs = space.boundary.map((p) => p[0])
  const zs = space.boundary.map((p) => p[1])
  const w = Math.max(...xs) - Math.min(...xs)
  const d = Math.max(...zs) - Math.min(...zs)
  const pad = Math.max(0.28, Math.max(w, d) * 0.08)
  const outer = facade && exteriorFacadeSpan(space, facade)
  return (
    <svg
      className="facade-position"
      role="img"
      aria-label="门头平面定位"
      viewBox={[Math.min(...xs) - pad, Math.min(...zs) - pad, w + 2 * pad, d + 2 * pad].join(' ')}
    >
      <polygon
        className="facade-position-boundary"
        points={space.boundary.map((p) => p.join(',')).join(' ')}
      />
      {[...space.openEdges, ...space.entrances].flatMap((opening, i) =>
        (openingPieces(space, opening) ?? []).map(({ a, b, edge }) => (
          <line
            key={i + '-' + edge}
            className="facade-position-entrance"
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
          />
        )),
      )}
      {facade && outer && (
        <>
          <line
            className="facade-plan-span"
            x1={outer.a[0]}
            y1={outer.a[1]}
            x2={outer.b[0]}
            y2={outer.b[1]}
          />
          <circle
            className="facade-position-start"
            cx={facade.a[0]}
            cy={facade.a[1]}
            r={pad * 0.19}
          >
            <title>沿边起点</title>
          </circle>
        </>
      )}
    </svg>
  )
}

function FacadeElevation({
  facade,
  preview,
  siStyle,
  market,
}: {
  facade: Facade
  preview: FacadePreview
  siStyle: SiStyle
  market: Market
}) {
  const gradient = useId().replace(/:/g, '')
  const top = facade.clearHeight + facade.fasciaHeight
  const { width, openingStart, openingEnd } = preview.frame
  const font = Math.max(0.16, Math.max(width, top) * 0.033)
  const pad = font * 3.5
  const colors = facadeColors(siStyle)
  const logo = facadeWordmark(market)
  const logoScale = preview.logoHeight / logo.height
  const logoY = top - facade.clearHeight - preview.logoOffset - preview.logoHeight
  const right = width + font * 1.5
  const left = -font * 1.5
  const dimension = (x: number, y: number, height: number, label: string) => (
    <g>
      <path
        d={`M${x - font * 0.2},${y}h${font * 0.4} M${x},${y}v${height} m${-font * 0.2},0h${font * 0.4}`}
      />
      <text
        x={x}
        y={y + height / 2}
        transform={`rotate(-90 ${x} ${y + height / 2})`}
        dy={-font * 0.3}
      >
        {label}
      </text>
    </g>
  )
  return (
    <svg
      className="facade-elevation"
      role="img"
      aria-label="门头正立面"
      data-facade-preset={preview.preset}
      viewBox={[
        -pad,
        Math.min(0, logoY) - pad,
        width + 2 * pad,
        top + 2 * pad - Math.min(0, logoY),
      ].join(' ')}
    >
      <defs>
        <linearGradient id={gradient} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop stopColor="#344d63" />
          <stop offset="1" stopColor="#849eac" />
        </linearGradient>
      </defs>
      <rect
        x={openingStart}
        y={facade.fasciaHeight}
        width={openingEnd - openingStart}
        height={facade.clearHeight}
        className="facade-elevation-opening"
      />
      {facadePieces(facade, preview).map((p, i) => (
        <rect
          key={i}
          x={p.x}
          y={top - p.y - p.h}
          width={p.w}
          height={p.h}
          fill={p.finish === 'screen' ? `url(#${gradient})` : colors[p.finish]}
        />
      ))}
      <g
        fill="#fffdf4"
        transform={`translate(${(width - preview.logoWidth) / 2} ${logoY}) scale(${logoScale})`}
      >
        {logo.paths.map((part, index) => (
          <path key={index} d={part.d} fillRule={part.evenOdd ? 'evenodd' : 'nonzero'} />
        ))}
      </g>
      <g className="facade-elevation-dims" fontSize={font} textAnchor="middle">
        <path
          d={`M0,${top}h${width} M0,${-font * 1.1}h${width} M0,${-font * 1.35}v${font * 0.5} M${width},${-font * 1.35}v${font * 0.5}`}
        />
        <text x={width / 2} y={-font * 1.38}>
          {mToMm(width)} mm
        </text>
        {dimension(
          left,
          facade.fasciaHeight,
          facade.clearHeight,
          `净高 ${mToMm(facade.clearHeight)}`,
        )}
        {dimension(right, 0, facade.fasciaHeight, `面高 ${mToMm(facade.fasciaHeight)}`)}
        <path d={`M${openingStart},${top + font * 0.8}H${openingEnd}`} />
        <text x={(openingStart + openingEnd) / 2} y={top + font * 1.8}>
          净宽 {mToMm(facade.openingWidth)} mm
        </text>
      </g>
    </svg>
  )
}

interface EditorProps {
  space: Space
  projectId: string
  nodeId: string
  siStyle: SiStyle
  market: Market
  onClose: () => void
}
const sideHallForms: FacadeKind[] = ['straight', 'corner', 'double']

export function FacadeEditor({ shop, ...props }: EditorProps & { shop: ShopType }) {
  const [kind, setKind] = useState<FacadeKind>(() => {
    const saved = props.space.facade && facadeKind(props.space.facade)
    if (saved && supportsFacade(shop, saved)) return saved
    return shop === 'island' ? 'island_hanging' : 'straight'
  })
  const formPicker =
    shop === 'side_hall' ? (
      <label className="facade-form-picker">
        门头形态
        <select
          value={kind}
          onChange={(event) => {
            const next = sideHallForms.find((value) => value === event.currentTarget.value)
            if (next) setKind(next)
          }}
        >
          {sideHallForms.map((value) => (
            <option key={value} value={value}>
              {FACADE_KIND_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
    ) : null
  return kind === 'straight' ? (
    <StraightFacadeEditor {...props} formPicker={formPicker} />
  ) : (
    <FacadeFormsEditor key={kind} {...props} kind={kind} formPicker={formPicker} />
  )
}

function StraightFacadeEditor({
  space,
  projectId,
  nodeId,
  siStyle,
  market,
  onClose,
  formPicker,
}: EditorProps & { formPicker: ReactNode }) {
  const [initial] = useState(space)
  const [draft, setDraft] = useState(() => initialDraft(initial))
  const recommendedEdge = suggestedFacadeEdge(initial)
  const hasRecommendedOpening = facadeEdgeSize(initial, recommendedEdge).hasOpening
  const [remove, setRemove] = useState(false)
  const mutation = useUpdateNodeSpace(projectId, nodeId)
  const result = parseFacade(initial, draft.edge, draft.dims, draft.settings)
  const facade = result.facade
  const preview = facade && reviewFacade(initial, facade, siStyle, market)
  function selectEdge(edge: number) {
    const s = facadeEdgeSize(initial, edge)
    setDraft((old) => ({
      ...old,
      edge,
      dims: {
        ...old.dims,
        offset: '0',
        width: String(mToMm(s.length)),
        openingWidth: String(mToMm(s.openingWidth)),
      },
    }))
  }

  function save(value: Facade | undefined) {
    const next = { ...initial }
    if (value) next.facade = value
    else delete next.facade
    void mutation
      .mutateAsync({ space: next, previousSpace: initial })
      .then(onClose, () => undefined)
  }

  const field = (label: string, key: keyof Dimensions, placeholder?: string) => (
    <FacadeNumber
      label={label}
      value={draft.dims[key]}
      placeholder={placeholder}
      onChange={(value) => setDraft((old) => ({ ...old, dims: { ...old.dims, [key]: value } }))}
    />
  )

  return (
    <section className="wb-card facade-editor" aria-label="门头设置">
      <h2>设置门头</h2>
      {formPicker}
      <p className="hint">常规直边边厅 · {siStyle}。先核对所在边，再录入实测门头和通行尺寸。</p>
      <ErrorMessage error={mutation.error} />
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (facade && !mutation.isPending) save(facade)
        }}
      >
        <div className="facade-editor-grid">
          <div className="facade-editor-previews">
            <section>
              <h3>平面定位</h3>
              <FacadePlan space={initial} facade={facade} />
            </section>
            <section>
              <h3>正立面预览</h3>
              {facade && preview ? (
                <FacadeElevation
                  facade={facade}
                  preview={preview}
                  siStyle={siStyle}
                  market={market}
                />
              ) : (
                <p className="hint">填写有效尺寸后显示正立面。</p>
              )}
            </section>
          </div>
          <div className="facade-editor-fields">
            <div className="facade-fields">
              <label className="facade-field-wide">
                所在边
                <select
                  value={draft.edge}
                  onChange={(e) => selectEdge(Number(e.currentTarget.value))}
                >
                  {initial.boundary.map((_, i) => (
                    <option key={i} value={i} disabled={facadeEdgeSize(initial, i).length < 0.1}>
                      第 {i + 1} 边 · {mToMm(facadeEdgeSize(initial, i).length)} mm
                      {i === recommendedEdge
                        ? hasRecommendedOpening
                          ? '（开放段）'
                          : '（建议）'
                        : ''}
                    </option>
                  ))}
                </select>
              </label>
              {hasRecommendedOpening && (
                <div className="facade-field-wide">
                  <button type="button" onClick={() => selectEdge(recommendedEdge)}>
                    按开放边定位
                  </button>
                </div>
              )}
              {field('沿边起点（mm）', 'offset')}
              {field('门头总宽（mm）', 'width')}
              {field('入口净宽（mm）', 'openingWidth')}
              {field('通行净高（mm）', 'clearHeight')}
              {field('门楣面高（mm）', 'fasciaHeight')}
            </div>
            <div className="facade-fields">
              <FacadeStyleFields
                si={siStyle}
                settings={draft.settings}
                onChange={(settings) => setDraft((old) => ({ ...old, settings }))}
              />
              {preview?.usesLed && (
                <>
                  {field('LED 屏宽（mm）', 'screenWidth', '使用总宽')}
                  {field('LED 内退（mm）', 'screenInset')}
                </>
              )}
            </div>
            {preview && facade && (
              <p className="facade-review-summary">
                {FACADE_PRESET_LABELS[preview.preset]} · LOGO 字高 {mToMm(preview.logoHeight)} mm ·
                顶部标高 {mToMm(roundM(facade.clearHeight + facade.fasciaHeight))} mm
              </p>
            )}
            {result.error && (
              <p className="error" role="status">
                {result.error}
              </p>
            )}
            {preview?.issues.length ? (
              <div className="facade-review" role="status">
                <strong>待复核</strong>
                <ul>
                  {preview.issues.map((issue) => (
                    <li key={issue.code}>{issue.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
        <div className="toolbar facade-editor-actions">
          <button type="submit" className="primary" disabled={!facade || mutation.isPending}>
            保存到当前节点
          </button>
          <button type="button" onClick={onClose} disabled={mutation.isPending}>
            取消
          </button>
          {space.facade && !remove && (
            <button type="button" onClick={() => setRemove(true)} disabled={mutation.isPending}>
              移除门头
            </button>
          )}
          {remove && (
            <button type="button" onClick={() => save(undefined)} disabled={mutation.isPending}>
              确认移除
            </button>
          )}
        </div>
      </form>
    </section>
  )
}
