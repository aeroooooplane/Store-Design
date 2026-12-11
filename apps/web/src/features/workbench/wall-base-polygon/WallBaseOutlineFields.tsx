import type { Fixture, Point, SiStyle, WallBaseFinish } from '@store/shared'
import { DEFAULT_WALL_BASE_FINISH, mToMm, mmToM } from '@store/shared'
import type { OutlineSelection } from './WallBaseOutlineLayer.tsx'
import {
  HardscapeNumberField,
  HardscapeSection,
  HardscapeSelectField,
} from '../../hardscape-properties/HardscapePropertiesCard.tsx'

export interface WallBaseOutlineEditor {
  editing: boolean
  selection: OutlineSelection | null
  points: readonly Point[]
  error: string
  onToggle: () => void
  onInsert: () => void
  onRemove: () => void
  onMove: (vertex: number, point: Point) => void
}

export function WallBaseOutlineFields({
  fixture,
  siStyle,
  onFinish,
  editor,
}: {
  fixture: Fixture
  siStyle?: SiStyle | undefined
  onFinish: (finish: WallBaseFinish) => void
  editor: WallBaseOutlineEditor
}) {
  const { editing, selection, points, error, onToggle, onInsert, onRemove, onMove } = editor
  const vertex = selection?.kind === 'vertex' ? selection.index : null
  const point = vertex === null ? undefined : points[vertex]
  return (
    <HardscapeSection title="墙面基层">
      <HardscapeSelectField
        label="材质"
        value={fixture.finish ?? DEFAULT_WALL_BASE_FINISH}
        onChange={(event) =>
          onFinish(
            event.target.value === 'matte_white_gypsum' ? 'matte_white_gypsum' : 'si_aluminum',
          )
        }
      >
        <option value="si_aluminum">
          {siStyle ? `${siStyle} ${siStyle === 'SI1.0' ? '灰色' : '黑色'}铝塑板` : 'SI 铝塑板'}
        </option>
        <option value="matte_white_gypsum">白色磨砂石膏板</option>
      </HardscapeSelectField>
      <div className="wall-base-outline-actions">
        <button type="button" onClick={onToggle} aria-pressed={editing}>
          {editing ? '完成轮廓编辑' : '编辑轮廓'}
        </button>
        {editing && (
          <>
            <button type="button" disabled={selection?.kind !== 'edge'} onClick={onInsert}>
              插入节点
            </button>
            <button
              type="button"
              disabled={vertex === null || points.length <= 3}
              onClick={onRemove}
            >
              删除节点
            </button>
          </>
        )}
      </div>
      {editing && (
        <p className="hint">
          {vertex !== null
            ? `第 ${vertex + 1} 个节点，共 ${points.length} 个。可拖动或输入坐标。`
            : selection?.kind === 'edge'
              ? `已选第 ${selection.index + 1} 条边，可在中点插入节点。`
              : '选边后插入节点，或直接拖动节点。'}
        </p>
      )}
      {editing &&
        point &&
        vertex !== null &&
        ([0, 1] as const).map((axis) => (
          <HardscapeNumberField
            key={`${vertex}-${axis}`}
            label={axis === 0 ? '节点 X' : '节点 Y'}
            step={10}
            value={mToMm(point[axis])}
            onCommit={(value) => {
              const next: [number, number] = [...point]
              next[axis] = mmToM(Number(value))
              onMove(vertex, next)
            }}
          />
        ))}
      {error && (
        <p className="wall-base-outline-error" role="alert">
          {error}
        </p>
      )}
    </HardscapeSection>
  )
}
