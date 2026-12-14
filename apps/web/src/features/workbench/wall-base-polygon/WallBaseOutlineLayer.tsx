import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { Point } from '@store/shared'
import './wall-base-outline.css'

export type OutlineSelection = { kind: 'edge' | 'vertex'; index: number }

type Drag = { id: number; start: Point; point: Point; from: Point; moved: boolean }

interface Props {
  points: readonly Point[]
  selection: OutlineSelection | null
  onSelect: (selection: OutlineSelection) => void
  onMove: (vertex: number, point: Point, commit: boolean, snap: boolean) => void
  onEdgeMove: (index: number, delta: Point, commit: boolean, snap: boolean) => void
  onCorrect: (index: number) => void
  onCancelMove: () => void
}

function planPoint(event: PointerEvent<SVGElement>): Point | null {
  const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM()
  if (!matrix) return null
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return [point.x, point.y]
}

function selectOnKey(event: KeyboardEvent<SVGElement>, select: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  event.stopPropagation()
  select()
}

/** The hit layer sits over the selected foundation only while editing vertices. */
export function WallBaseOutlineLayer({
  points,
  selection,
  onSelect,
  onMove,
  onCorrect,
  onEdgeMove,
  onCancelMove,
}: Props) {
  const drag = useRef<Drag | null>(null)
  function moveEdge(event: PointerEvent<SVGLineElement>, index: number, commit: boolean) {
    const current = drag.current
    if (!current || event.pointerId !== current.id) return
    if (commit) drag.current = null
    const point = planPoint(event)
    if (!point) {
      onCancelMove()
      return
    }
    if (
      !current.moved &&
      Math.hypot(event.clientX - current.from[0], event.clientY - current.from[1]) < 3
    )
      return
    current.moved = true
    onEdgeMove(
      index,
      [point[0] - current.start[0], point[1] - current.start[1]],
      commit,
      !event.altKey,
    )
  }
  return (
    <g className="wall-base-outline" aria-label="墙面基层轮廓">
      {points.map(([x, z], index) => {
        const [nextX, nextZ] = points[(index + 1) % points.length]!
        const select = () => onSelect({ kind: 'edge', index })
        return (
          <line
            key={index}
            className="wall-base-outline-edge"
            x1={x}
            y1={z}
            x2={nextX}
            y2={nextZ}
            vectorEffect="non-scaling-stroke"
            role="button"
            tabIndex={0}
            aria-label={`选择墙面基层第 ${index + 1} 条边`}
            aria-pressed={selection?.kind === 'edge' && selection.index === index}
            onPointerDown={(event) => {
              event.stopPropagation()
              if (event.button !== 0) return
              select()
              const start = planPoint(event)
              if (!start) return
              drag.current = {
                id: event.pointerId,
                start,
                point: [x, z],
                from: [event.clientX, event.clientY],
                moved: false,
              }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => moveEdge(event, index, false)}
            onPointerUp={(event) => moveEdge(event, index, true)}
            onLostPointerCapture={() => {
              if (drag.current) {
                drag.current = null
                onCancelMove()
              }
            }}
            onDoubleClick={(event) => {
              event.stopPropagation()
              onCorrect(index)
            }}
            onKeyDown={(event) => selectOnKey(event, select)}
          />
        )
      })}
      {points.map(([x, z], index) => {
        const select = () => onSelect({ kind: 'vertex', index })
        function release(event: PointerEvent<SVGCircleElement>, commit: boolean) {
          const current = drag.current
          if (!current || current.id !== event.pointerId) return
          drag.current = null
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
          if (!current.moved) return
          if (commit) {
            const point = planPoint(event)
            if (point) {
              onMove(
                index,
                [
                  current.point[0] + point[0] - current.start[0],
                  current.point[1] + point[1] - current.start[1],
                ],
                true,
                !event.altKey,
              )
              return
            }
          }
          onCancelMove()
        }

        return (
          <circle
            key={index}
            className="wall-base-outline-vertex"
            cx={x}
            cy={z}
            r={0.014}
            vectorEffect="non-scaling-stroke"
            role="button"
            tabIndex={0}
            aria-label={`选择墙面基层第 ${index + 1} 个节点`}
            aria-pressed={selection?.kind === 'vertex' && selection.index === index}
            onKeyDown={(event) => selectOnKey(event, select)}
            onPointerDown={(event) => {
              event.stopPropagation()
              if (event.button !== 0) return
              select()
              const start = planPoint(event)
              if (!start) return
              drag.current = {
                id: event.pointerId,
                start,
                point: [x, z],
                from: [event.clientX, event.clientY],
                moved: false,
              }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              const current = drag.current
              if (!current || current.id !== event.pointerId) return
              if (
                !current.moved &&
                Math.hypot(event.clientX - current.from[0], event.clientY - current.from[1]) < 3
              )
                return
              const point = planPoint(event)
              if (!point) return
              current.moved = true
              onMove(
                index,
                [
                  current.point[0] + point[0] - current.start[0],
                  current.point[1] + point[1] - current.start[1],
                ],
                false,
                !event.altKey,
              )
            }}
            onPointerUp={(event) => release(event, true)}
            onPointerCancel={(event) => release(event, false)}
            onLostPointerCapture={(event) => release(event, false)}
          />
        )
      })}
    </g>
  )
}
