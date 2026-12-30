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
import './led.css'

type RectPoint = { x: number; y: number }
const mm = (value: number) => Math.round(value * 1000)
function Dimension({
  name,
  value,
  step,
  change,
}: {
  name: string
  value: number
  step: number
  change: (value: number) => void
}) {
  return (
    <div className="led-field">
      <span>{name} mm</span>
      <div>
        <button type="button" aria-label={'减少' + name} onClick={() => change(value - step)}>
          −
        </button>
        <input
          key={mm(value)}
          type="number"
          aria-label={name}
          defaultValue={mm(value)}
          step={mm(step)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const n = e.currentTarget.valueAsNumber
            e.currentTarget.value = String(mm(value))
            if (Number.isFinite(n) && n !== mm(value)) change(n / 1000)
          }}
        />
        <button type="button" aria-label={'增加' + name} onClick={() => change(value + step)}>
          ＋
        </button>
      </div>
    </div>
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
    [upload, setUpload] = useState(false)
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
      bottom: bottom + item.h - row * dy,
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
  function fit(fill: boolean) {
    if (!face) return
    const { low, high } = clearance(face, item, layout)
    const left = face.corner ? ledCount(face.corner - low, w) : 0,
      right = ledCount(high - (face.corner || low), w)
    if (right < 1 || (face.corner && left < 1) || (!fill && high - low < width - 0.00001)) {
      setError('净空不足，请先调整屏幕或其他道具。')
      return
    }
    const columns = fill ? left + right : l.columns,
      rows = fill ? ledCount(face.height, h) : l.rows
    update({
      left: fill ? left : l.left,
      columns,
      rows,
      bottom: (face.height - rows * h) / 2,
      offset: (low + high - columns * w) / 2,
    })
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
  return (
    <section className="wb-card led-panel" aria-label="LED 屏">
      <div className="led-field">
        <b>LED 屏</b>
        <button
          type="button"
          disabled={item.locked}
          onClick={() => dispatch({ type: 'remove', id: item.id })}
        >
          删除
        </button>
      </div>
      <fieldset disabled={item.locked}>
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
            <details open>
              <summary>展开框选</summary>
              <svg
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
            </details>
            <div className="led-pair">
              <button type="button" aria-pressed={!l.horizontal} onClick={() => orient(false)}>
                竖铺 160 × 320
              </button>
              <button type="button" aria-pressed={l.horizontal} onClick={() => orient(true)}>
                横铺 320 × 160
              </button>
            </div>
            {face.corner ? (
              <>
                <Dimension
                  name="左段宽"
                  value={l.left * w}
                  step={w}
                  change={(v) => {
                    const left = Math.max(1, Math.min(ledCount(face.corner, w), Math.round(v / w)))
                    update({ left, columns: left + l.columns - l.left })
                  }}
                />
                <Dimension
                  name="右段宽"
                  value={(l.columns - l.left) * w}
                  step={w}
                  change={(v) => update({ columns: l.left + Math.max(1, Math.round(v / w)) })}
                />
              </>
            ) : (
              <>
                <Dimension
                  name={face.arc ? '显示弧长' : '屏宽'}
                  value={width}
                  step={w}
                  change={(v) =>
                    update({
                      columns: Math.max(1, Math.min(ledCount(face.length, w), Math.round(v / w))),
                    })
                  }
                />
                <Dimension
                  name="左侧留白"
                  value={l.offset}
                  step={0.01}
                  change={(offset) => update({ offset })}
                />
              </>
            )}
            <Dimension
              name="屏高"
              value={item.h}
              step={h}
              change={(v) =>
                update({ rows: Math.max(1, Math.min(ledCount(face.height, h), Math.round(v / h))) })
              }
            />
            <Dimension
              name="离地高度"
              value={bottom}
              step={0.01}
              change={(bottom) => update({ bottom })}
            />
            <div className="led-pair">
              <button type="button" onClick={() => fit(false)}>
                {face.corner ? '高度居中' : '净空居中'}
              </button>
              <button type="button" onClick={() => fit(true)}>
                铺满净空
              </button>
            </div>
          </>
        )}
        {error && <span role="alert">{error}</span>}
        <b>播放画面</b>
        {!item.artwork && (
          <div className="led-pair">
            {(['cover', 'contain'] as const).map((fit) => (
              <button
                key={fit}
                type="button"
                aria-pressed={l.fit === fit}
                onClick={() => update({ fit })}
              >
                {fit === 'cover' ? '铺满裁切' : '完整显示'}
              </button>
            ))}
          </div>
        )}
        <div className="led-pair">
          <button
            type="button"
            aria-pressed={!!item.artwork || upload}
            onClick={() => setUpload(!upload)}
          >
            自定义素材
          </button>
          <button
            type="button"
            aria-pressed={!item.artwork && !upload}
            onClick={() => {
              setUpload(false)
              dispatch({ type: 'setArtwork', id: item.id, artwork: null })
            }}
          >
            广告机视频
          </button>
        </div>
        {(upload || item.artwork) && projectId && (
          <ModelArtworkEditor item={item} projectId={projectId} dispatch={dispatch} />
        )}
        <button type="button" onClick={() => put(face, { fit: l.fit })}>
          恢复默认尺寸
        </button>
      </fieldset>
    </section>
  )
}
