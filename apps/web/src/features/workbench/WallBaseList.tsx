import type { WallBaseFinish } from '@store/shared'
import './wall-base-list.css'

export interface WallBaseFinishOption {
  value: WallBaseFinish
  name: string
  color: string
}

interface WallBaseListProps {
  walls: { id: string; finish?: WallBaseFinish | undefined }[]
  selectedId?: string | undefined
  defaultFinish: WallBaseFinish
  finishes: readonly WallBaseFinishOption[]
  onSelect: (id: string) => void
  onFinishChange: (id: string, finish: WallBaseFinish) => void
}

/** Material controls are siblings of selection so they never select a wall. */
export function WallBaseList({
  walls,
  selectedId,
  defaultFinish,
  finishes,
  onSelect,
  onFinishChange,
}: WallBaseListProps) {
  return (
    <div className="wall-base-list" aria-label="墙面基层列表">
      {walls.map((wall, index) => {
        const name = `墙面基层${String(index + 1).padStart(2, '0')}`
        return (
          <div className="wall-base-row" key={wall.id}>
            <button
              type="button"
              className="wall-base-select"
              aria-pressed={wall.id === selectedId}
              onClick={() => onSelect(wall.id)}
            >
              {name}
            </button>
            <div className="wall-base-finishes" role="group" aria-label={`${name}材质`}>
              {finishes.map((finish) => (
                <button
                  key={finish.value}
                  type="button"
                  className="wall-base-swatch"
                  style={{ backgroundColor: finish.color }}
                  aria-label={`${name}：${finish.name}`}
                  title={finish.name}
                  aria-pressed={(wall.finish ?? defaultFinish) === finish.value}
                  onClick={() => onFinishChange(wall.id, finish.value)}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
