import { useState } from 'react'
import type { Dispatch, PointerEvent } from 'react'
import {
  ledCount,
  ledFaces,
  ledWidth,
  makeLed,
  moduleSize,
  ledAt,
  itemElevation,
  obbCorners,
  placedBox,
} from '@store/shared'
import type { Layout, LayoutItem, Space, ShopType, LedFace, LedInput } from '@store/shared'
import type { EditorAction } from '../editor-state.ts'
import { ModelArtworkEditor } from '../model-artwork/ModelArtworkEditor.tsx'
import {
  AlignHorizontalJustifyCenter,
  Image,
  Monitor,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react'
import { CommitInput } from '../../../components/CommitInput.tsx'
import { LightboxDialog } from '../lightbox/LightboxDialog.tsx'
import '../lightbox/lightbox-properties.css'
import { LedButton, LedStepper, LedPreview } from './LedControls.tsx'
import './led.css'

type RectPoint = { x: number; y: number }
const mm = (value: number) => Math.round(value * 1000)

function Dimension({
  name,
  value,
  change,
}: {
  name: string
  value: number
  change: (v: number) => void
}) {
  return (
    <label className="led-field">
      {name}
      <span className="led-input">
        <CommitInput
          aria-label={name}
          min={0}
          step={10}
          value={mm(value)}
          onCommit={(v) => change(Number(v) / 1000)}
        />
        mm
      </span>
    </label>
  )
}
function clearance(face: LedFace, item: LayoutItem, layout: Layout) {
  const l = item.led!,
    start = l.offset,
    end = start + ledWidth(l),
    y = itemElevation(item)
  let low = 0,
    high = face.length
  for (const other of layout.items) {
    if (
      other.id === item.id ||
      itemElevation(other) >= y + item.h ||
      itemElevation(other) + other.h <= y
    )
      continue
    const samples = (other.led?.path ?? obbCorners(placedBox(other))).map((p) => ledAt(face, p))
    if (!samples.some((p) => p.gap < 0.14)) continue
    const a = Math.min(...samples.map((p) => p.at)),
      b = Math.max(...samples.map((p) => p.at))
    if (b <= start + 0.001) low = Math.max(low, b)
    else if (a >= end - 0.001) high = Math.min(high, a)
    else if ((a + b) / 2 < (start + end) / 2) low = Math.max(low, b)
    else high = Math.min(high, a)
  }
  return { low, high }
}
export function LedPanel({
  item,
  layout,
  space,
  shopType,
  projectId,
  dispatch,
}: {
  item: LayoutItem
  layout: Layout
  space: Space
  shopType: ShopType
  projectId?: string | undefined
  dispatch: Dispatch<EditorAction>
}) {
  const [error, setError] = useState(''),
    [drag, setDrag] = useState<[RectPoint, RectPoint] | null>(null),
    [upload, setUpload] = useState(false),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState(false)
  const [split, setSplit] = useState({ total: 0, left: 0 })
  const faces = ledFaces(space, layout.fixtures ?? [], shopType, layout),
    l = item.led!
  const face = faces.find((f) => f.host === l.host && f.face === l.face)
  const [w, h] = moduleSize(l.horizontal),
    width = ledWidth(l),
    bottom = itemElevation(item)
  function put(target: LedFace | undefined, values: LedInput) {
    if (!target) return
    const next = makeLed(target, item.id, values, item)
    if (!next) {
      setError('安装面不足一块模组，或墙面基层深度不足 100 mm。')
      return
    }
    setError('')
    dispatch({ type: 'putLed', item: next })
  }
  function update(patch: LedInput) {
    const row = patch.rows ?? l.rows
    const [step, dy] = moduleSize(patch.horizontal ?? l.horizontal)
    const newWidth = (patch.columns ?? l.columns) * step
    put(face, {
      ...l,
      offset: l.offset + (width - newWidth) / 2,
      bottom: row === l.rows && dy === h ? bottom : bottom + item.h - row * dy,
      ...patch,
    })
  }
  function orient(horizontal: boolean) {
    if (l.horizontal === horizontal) return
    const [step, dy] = moduleSize(horizontal)
    const left = face?.corner ? Math.max(1, Math.round((l.left * w) / step)) : 0
    update({
      horizontal,
      columns: Math.max(left + 1, Math.round(width / step)),
      rows: Math.max(1, Math.round(item.h / dy)),
      left,
    })
  }

  const first = face?.corner
    ? l.left
    : split.total === l.columns
      ? split.left
      : Math.floor(l.columns / 2)
  const end = l.columns - first
  const marks = Array.from({ length: l.columns - 1 }, (_, i) => (i + 1) / l.columns)
  function fit(fill: boolean) {
    if (!face) return
    const { low, high } = clearance(face, item, layout)
    const leftMax = face.corner ? ledCount(face.corner - low, w) : 0
    const rightMax = ledCount(high - (face.corner || low), w)
    const movable = l.columns
    const minLeft = Math.max(1, movable - rightMax)
    const maxLeft = Math.min(leftMax, movable - 1)
    if (
      rightMax < 1 ||
      (face.corner && leftMax < 1) ||
      (!fill && (high - low < width - 0.00001 || (face.corner && minLeft > maxLeft)))
    ) {
      setError('净空不足，请先调整屏幕或其他道具。')
      return
    }
    if (!fill) {
      // A fold is pinned to a real wall corner. Balance the outer margins in whole modules.
      const offset = (low + high - width) / 2
      const left = face.corner
        ? Math.max(minLeft, Math.min(maxLeft, Math.round((face.corner - offset) / w)))
        : 0
      if (face.corner ? left === l.left : Math.abs(offset - l.offset) < 1e-6) {
        setError('')
        return
      }
      update({ left, offset, bottom })
      return
    }
    const columns = leftMax + rightMax,
      rows = ledCount(face.height, h)
    update({
      left: leftMax,
      columns,
      rows,
      bottom: (face.height - rows * h) / 2,
      offset: (low + high - columns * w) / 2,
    })
  }

  function edge(direction: -1 | 1, delta: -1 | 1) {
    if (!face) return
    const left = direction === -1
    if (face.corner) {
      update({ columns: l.columns + delta, left: first + (left ? delta : 0), bottom })
    } else {
      const total = l.columns + delta
      // Keep the opposite edge stationary when adding or trimming a column.
      const offset = l.offset - (left ? delta * w : 0)
      if (total < 1 || offset < -1e-6 || offset + total * w > face.length + 1e-6) return
      setSplit({ total, left: Math.min(total, Math.max(0, first + (left ? delta : 0))) })
      update({ columns: total, offset: Math.max(0, offset), bottom })
    }
  }
  function resizeHeight(rows: number) {
    if (face) update({ rows: Math.max(1, Math.min(ledCount(face.height, h), rows)) })
  }
  function setFit(fit: 'cover' | 'contain') {
    if (fit === (item.artwork?.fit ?? l.fit)) return
    if (item.artwork)
      dispatch({ type: 'setArtwork', id: item.id, artwork: { ...item.artwork, fit } })
    else update({ fit })
  }
  const xy = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    }
  }
  function rect([a, b]: [RectPoint, RectPoint]) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    }
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (!drag || !face) return
    const r = rect([drag[0], xy(e)])
    setDrag(null)
    const a = r.x * face.length,
      b = (r.x + r.width) * face.length
    const left = face.corner ? ledCount(face.corner - a, w) : 0,
      cols = ledCount(b - (face.corner || a), w),
      rows = ledCount(r.height * face.height, h)
    if (rows < 1 || cols < 1 || (face.corner && left < 1)) {
      setError(face.corner ? '请跨过虚线，两侧至少各留一列。' : '请至少框选一个完整模组。')
      return
    }
    update({
      rows,
      left,
      columns: left + cols,
      offset: (a + b - cols * w) / 2,
      bottom: (1 - r.y - r.height / 2) * face.height - (rows * h) / 2,
    })
  }

  const displayFit = item.artwork?.fit ?? l.fit
  function side(direction: -1 | 1) {
    if (!face) return null
    const left = direction === -1,
      count = left ? first : end
    const room = left ? l.offset : face.length - l.offset - width
    const canTrim = face.corner ? count > 1 : l.columns > 1
    return (
      <LedStepper
        label={left ? '左端' : '右端'}
        value={count + ' 列'}
        step={'一列 · ' + mm(w) + ' mm'}
        more={room + 1e-6 >= w ? () => edge(direction, 1) : undefined}
        less={canTrim ? () => edge(direction, -1) : undefined}
        trim={!!face.corner && count === 1}
      />
    )
  }
  return (
    <section className="wb-card led-panel" aria-label="LED 屏">
      <div className="led-bar">
        <h3>
          <Monitor size={16} />
          LED 屏
        </h3>
        <LedButton
          className="icon-button"
          aria-label="删除 LED 屏"
          hint="删除 LED 屏"
          disabled={item.locked}
          onClick={() => dispatch({ type: 'remove', id: item.id })}
        >
          <Trash2 size={16} />
        </LedButton>
      </div>
      <fieldset disabled={item.locked}>
        <div className="led-line">
          <LedButton
            hint="使用内置循环视频"
            aria-pressed={!item.artwork && !upload}
            onClick={() => {
              if (item.artwork) dispatch({ type: 'setArtwork', id: item.id, artwork: null })
            }}
          >
            <Image size={16} />
            常规画面
          </LedButton>
          <LedButton
            hint="上传图片或 PDF 首页，最大 16 MiB"
            disabled={!projectId}
            aria-pressed={!!item.artwork || upload}
            onClick={() => setUpload(true)}
          >
            <Upload size={16} />
            自定义
          </LedButton>
        </div>
        <div className="led-switch">
          <LedButton
            aria-pressed={displayFit === 'cover'}
            hint="铺满屏幕，裁切超出部分"
            disabled={!face && !item.artwork}
            onClick={() => setFit('cover')}
          >
            满铺裁切
          </LedButton>
          <LedButton
            aria-pressed={displayFit === 'contain'}
            hint="保留整个画面，空白处留黑"
            disabled={!face && !item.artwork}
            onClick={() => setFit('contain')}
          >
            完整画面
          </LedButton>
        </div>
        {face ? (
          <>
            <div className="led-trio">
              {side(-1)}
              <LedStepper
                label="屏高"
                value={mm(item.h) + ' mm'}
                step={'一行 · ' + mm(h) + ' mm'}
                more={
                  l.rows < ledCount(face.height, h) ? () => resizeHeight(l.rows + 1) : undefined
                }
                less={l.rows > 1 ? () => resizeHeight(l.rows - 1) : undefined}
              >
                <span className="led-input">
                  <CommitInput
                    aria-label="屏高"
                    value={mm(item.h)}
                    min={mm(h)}
                    max={mm(face.height)}
                    step={10}
                    onCommit={(v) => resizeHeight(Math.round(Number(v) / mm(h)))}
                  />
                  mm
                </span>
              </LedStepper>
              {side(1)}
            </div>
            <div className="led-line">
              <label className="led-input">
                离地高度
                <CommitInput
                  aria-label="离地高度"
                  min={0}
                  max={mm(face.height - item.h)}
                  value={mm(bottom)}
                  step={10}
                  onCommit={(v) => update({ bottom: Number(v) / 1000 })}
                />
                mm
              </label>
              <LedButton
                hint={
                  face.corner
                    ? '按整列平衡两端净空，离地高度不变'
                    : '按墙面左右净空居中，离地高度不变'
                }
                onClick={() => fit(false)}
              >
                <AlignHorizontalJustifyCenter size={16} />
                居中
              </LedButton>
            </div>
            <div className="led-switch">
              <LedButton
                aria-pressed={l.horizontal}
                hint="单块 320 × 160 mm"
                onClick={() => orient(true)}
              >
                <RectangleHorizontal size={16} />
                横铺
              </LedButton>
              <LedButton
                aria-pressed={!l.horizontal}
                hint="单块 160 × 320 mm"
                onClick={() => orient(false)}
              >
                <RectangleVertical size={16} />
                竖铺
              </LedButton>
            </div>
            <LedButton
              hint="恢复默认尺寸"
              onClick={() => {
                setSplit({ total: 0, left: 0 })
                put(face, { fit: l.fit })
              }}
            >
              <RotateCcw size={16} />
              默认尺寸
            </LedButton>
          </>
        ) : (
          <span role="alert">原安装面已变更，请检查墙面。</span>
        )}
        {error && (
          <span role="alert" className="error inline">
            {error}
          </span>
        )}
        <LedPreview
          item={item}
          marks={marks}
          editing={editing || !face}
          toggle={() => {
            setEditing(!editing)
            setDrag(null)
          }}
        >
          <label className="led-field">
            安装面
            <select
              value={face ? faces.indexOf(face) : ''}
              onChange={(e) => {
                const target = faces[Number(e.target.value)]!
                const left = target.corner ? Math.max(1, Math.floor(l.columns / 2)) : 0
                put(target, {
                  horizontal: l.horizontal,
                  columns: l.columns,
                  rows: l.rows,
                  left,
                  bottom,
                  fit: l.fit,
                })
              }}
            >
              {!face && (
                <option value="" disabled>
                  请重新选择
                </option>
              )}
              {faces.map((f, i) => (
                <option key={i} value={i}>
                  {f.corner ? '转角 · ' : ''}
                  {f.name}
                </option>
              ))}
            </select>
          </label>

          {face && (
            <>
              <svg
                className="led-placement"
                aria-label="拖框指定 LED 铺设区域"
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
                style={{ aspectRatio: String(face.length / face.height) }}
                onPointerDown={(e) => {
                  if (item.locked || e.button !== 0) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  setDrag([xy(e), xy(e)])
                }}
                onPointerMove={(e) => {
                  if (drag) setDrag([drag[0], xy(e)])
                }}
                onPointerUp={finish}
                onPointerCancel={() => setDrag(null)}
              >
                <rect
                  x={l.offset / face.length}
                  y={1 - (bottom + item.h) / face.height}
                  width={width / face.length}
                  height={item.h / face.height}
                  fill="#384b61"
                />
                {Array.from({ length: l.columns - 1 }, (_, i) => (
                  <path
                    key={i}
                    d={
                      'M' +
                      (l.offset + w * (i + 1)) / face.length +
                      ' ' +
                      (1 - (bottom + item.h) / face.height) +
                      'v' +
                      item.h / face.height
                    }
                    stroke="#ffffff40"
                    strokeWidth=".7"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {Array.from({ length: l.rows - 1 }, (_, i) => (
                  <path
                    key={i}
                    d={
                      'M' +
                      l.offset / face.length +
                      ' ' +
                      (1 - (bottom + h * (i + 1)) / face.height) +
                      'h' +
                      width / face.length
                    }
                    stroke="#ffffff40"
                    strokeWidth=".7"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {!!face.corner && (
                  <path
                    d={'M' + face.corner / face.length + ' 0V1'}
                    stroke="#f5ae00"
                    strokeWidth="2"
                    strokeDasharray="4 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {drag && (
                  <rect
                    {...rect(drag)}
                    fill="#ffda2555"
                    stroke="#efb900"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>

              {face.corner ? (
                <>
                  <Dimension
                    name="左段宽"
                    value={l.left * w}

                    change={(v) => {
                      const left = Math.max(
                        1,
                        Math.min(ledCount(face.corner, w), Math.round(v / w)),
                      )
                      update({ left, columns: left + l.columns - l.left })
                    }}
                  />
                  <Dimension
                    name="右段宽"
                    value={(l.columns - l.left) * w}

                    change={(v) => update({ columns: l.left + Math.max(1, Math.round(v / w)) })}
                  />
                </>
              ) : (
                <>
                  <Dimension
                    name={face.arc ? '显示弧长' : '屏宽'}
                    value={width}

                    change={(v) =>
                      update({
                        columns: Math.max(1, Math.min(ledCount(face.length, w), Math.round(v / w))),
                      })
                    }
                  />
                  <Dimension
                    name="左侧留白"
                    value={l.offset}

                    change={(offset) => update({ offset })}
                  />
                </>
              )}

              <button type="button" onClick={() => fit(true)}>
                铺满净空
              </button>
            </>
          )}
        </LedPreview>
      </fieldset>
      {upload && projectId && (
        <LightboxDialog title="自定义 LED 画面" busy={busy} onClose={() => setUpload(false)}>
          <ModelArtworkEditor
            item={item}
            projectId={projectId}
            onBusyChange={setBusy}
            dispatch={(action) => {
              dispatch(action)
              if (action.type === 'setArtwork') setUpload(false)
            }}
          />
        </LightboxDialog>
      )}
    </section>
  )
}
