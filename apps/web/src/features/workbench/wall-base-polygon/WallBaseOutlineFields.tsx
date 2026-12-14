import type { Point } from '@store/shared'
import type { OutlineSelection } from './WallBaseOutlineLayer.tsx'
import { HardscapeNumberField } from '../../hardscape-properties/HardscapePropertiesCard.tsx'
import { edgeAngle } from './wall-edge.ts'

export interface WallBaseOutlineEditor {
  editing: boolean
  selection: OutlineSelection | null
  points: readonly Point[]
  error: string
  edge: number
  orth: boolean
  lock: boolean
  onOrth: () => void
  onLock: () => void
  onEdge: (index: number) => void
  onAngle: (angle: number) => void
  onToggle: () => void
  onInsert: () => void
  onRemove: () => void
}
export function WallBaseOutlineFields({ editor: e }: { editor: WallBaseOutlineEditor }) {
  const vertex = e.selection?.kind === 'vertex'
  return (
    <>
      <div className="hardscape-field has-action">
        <select
          aria-label="选边"
          value={vertex ? 'node' : e.edge}
          onChange={(event) => e.onEdge(Number(event.target.value))}
        >
          {vertex && (
            <option disabled value="node">
              点 {e.edge + 1}
            </option>
          )}
          {e.points.map((_, i) => (
            <option key={i} value={i}>
              边 {i + 1}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={vertex ? e.onRemove : e.onInsert}
          disabled={vertex ? e.points.length <= 3 : e.points.length >= 64}
        >
          {vertex ? '删除节点' : '＋ 添加节点'}
        </button>
        <button type="button" aria-pressed={e.orth} onClick={e.onOrth}>
          正交
        </button>
      </div>
      <HardscapeNumberField
        key={e.edge}
        label="边角度"
        unit="°"
        step={0.1}
        value={edgeAngle(e.points, e.edge)}
        onCommit={(v) => e.onAngle(Number(v))}
        action={
          <button type="button" title="格点锁定（50 mm）" aria-pressed={e.lock} onClick={e.onLock}>
            锁点
          </button>
        }
      />
    </>
  )
}
