import { useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

const GAP = 8
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
export const resizeEdges = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'] as const
export type ResizeEdge = (typeof resizeEdges)[number]

/** Keep the launcher and panel anchored to the same viewport corner. */
export function useAgentWindow(open: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ right: 16, bottom: 16 })
  const [size, setSize] = useState({ width: 400, height: 620 })
  const [active, setActive] = useState(false)
  const gesture = useRef<{
    id: number
    x: number
    y: number
    rect: DOMRect
    edge?: ResizeEdge
    moved: boolean
    capture: Element
  } | null>(null)
  const suppressClick = useRef(false)

  useLayoutEffect(() => {
    const fit = () => {
      const rect = ref.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.min(rect.width, window.innerWidth - GAP * 2)
      const height = Math.min(rect.height, window.innerHeight - GAP * 2)
      setPosition((p) => ({
        right: clamp(p.right, GAP, window.innerWidth - width - GAP),
        bottom: clamp(p.bottom, GAP, window.innerHeight - height - GAP),
      }))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [open])

  function start(event: ReactPointerEvent, edge?: ResizeEdge) {
    if (event.button !== 0 || event.isPrimary === false) return
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    suppressClick.current = false
    gesture.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      rect,
      edge,
      moved: false,
      capture: event.currentTarget,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    // Preserve focus when dragging the title; resizing must not select page text.
    if (edge) event.preventDefault()
  }

  function resize(rect: DOMRect, edge: ResizeEdge, dx: number, dy: number) {
    const minWidth = Math.min(340, window.innerWidth - GAP * 2)
    const minHeight = Math.min(360, window.innerHeight - GAP * 2)
    const left = edge.includes('w') ? clamp(rect.left + dx, GAP, rect.right - minWidth) : rect.left
    const right = edge.includes('e')
      ? clamp(rect.right + dx, rect.left + minWidth, window.innerWidth - GAP)
      : rect.right
    const top = edge.includes('n') ? clamp(rect.top + dy, GAP, rect.bottom - minHeight) : rect.top
    const bottom = edge.includes('s')
      ? clamp(rect.bottom + dy, rect.top + minHeight, window.innerHeight - GAP)
      : rect.bottom
    setSize({ width: right - left, height: bottom - top })
    setPosition({ right: window.innerWidth - right, bottom: window.innerHeight - bottom })
  }

  function move(event: ReactPointerEvent) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    const dx = event.clientX - g.x
    const dy = event.clientY - g.y
    if (!g.moved && Math.hypot(dx, dy) < 5) return
    g.moved = true
    suppressClick.current = true
    setActive(true)
    if (g.edge) resize(g.rect, g.edge, dx, dy)
    else
      setPosition({
        right: clamp(
          window.innerWidth - g.rect.right - dx,
          GAP,
          window.innerWidth - g.rect.width - GAP,
        ),
        bottom: clamp(
          window.innerHeight - g.rect.bottom - dy,
          GAP,
          window.innerHeight - g.rect.height - GAP,
        ),
      })
  }

  function end(event: ReactPointerEvent) {
    if (gesture.current?.id !== event.pointerId) return
    const capture = gesture.current.capture
    gesture.current = null
    setActive(false)
    if (capture.hasPointerCapture(event.pointerId)) capture.releasePointerCapture(event.pointerId)
  }

  return {
    ref,
    position,
    size,
    active,
    start,
    events: {
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
    allowClick: (keyboard = false) => {
      const allowed = keyboard || !suppressClick.current
      suppressClick.current = false
      return allowed
    },
    resizeWithKeyboard: (dx: number, dy: number) => {
      const rect = ref.current?.getBoundingClientRect()
      if (rect) resize(rect, 'se', dx, dy)
    },
  }
}
