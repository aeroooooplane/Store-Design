import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { toWorld } from './usePlanDrag.ts'

type Pan = {
  pointer: number
  x: number
  y: number
  left: number
  top: number
  scale: number
  secondary: boolean
  canPan: boolean
  moved: boolean
}

// Only the live plan changes its viewport. The SVG's screen matrix remains
// the single coordinate conversion for picking, snapping and dragging.
export function usePlanNavigation(
  forwarded: Ref<SVGSVGElement> | undefined,
  fit: string,
  enabled: boolean,
  background: (() => void) | undefined,
) {
  const ref = useRef<SVGSVGElement>(null)
  useImperativeHandle(forwarded, () => ref.current!, [])
  const clear = useRef(background)
  useLayoutEffect(() => {
    clear.current = background
  }, [background])
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    node.setAttribute('viewBox', fit)
    if (!enabled) return
    const svg = node
    const [x, y, w, h] = fit.split(' ').map(Number) as [number, number, number, number]
    let left = x,
      top = y,
      zoom = 1
    let pan: Pan | null = null
    let pressed: number | null = null
    const blank = (target: EventTarget | null) =>
      target === svg || (target instanceof Element && target.classList.contains('plan-floor'))
    function draw() {
      svg.setAttribute('viewBox', [left, top, w / zoom, h / zoom].join(' '))
    }
    function wheel(e: WheelEvent) {
      if (!e.deltaY) return
      e.preventDefault()
      if (pressed !== null || e.buttons) return
      const point = toWorld(svg, e)
      if (!point) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? svg.clientHeight : 1
      const factor = Math.exp(-Math.max(-400, Math.min(400, e.deltaY * unit)) * 0.0018)
      const next = Math.max(0.2, Math.min(20, zoom * factor))
      left = point[0] + ((left - point[0]) * zoom) / next
      top = point[1] + ((top - point[1]) * zoom) / next
      zoom = next
      draw()
    }
    function down(e: PointerEvent) {
      const secondary = e.button === 2
      if ((!secondary && e.button !== 0) || pressed !== null) return
      pressed = e.pointerId
      if (secondary) {
        // A right drag may start on an item or handle without selecting it.
        e.preventDefault()
        e.stopPropagation()
      } else if (!blank(e.target)) return
      const canPan = secondary || e.pointerType === 'touch' || e.pointerType === 'pen'
      const scale = svg.getScreenCTM()?.a
      if (!scale) {
        if (!secondary) clear.current?.()
        return
      }
      pan = {
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        left,
        top,
        scale,
        secondary,
        canPan,
        moved: false,
      }
      svg.setPointerCapture(e.pointerId)
    }
    function move(e: PointerEvent) {
      if (!pan || e.pointerId !== pan.pointer) return
      const dx = e.clientX - pan.x,
        dy = e.clientY - pan.y
      if (!pan.moved && Math.hypot(dx, dy) < 3) return
      pan.moved = true
      if (!pan.canPan) return
      svg.style.cursor = 'grabbing'
      left = pan.left - dx / pan.scale
      top = pan.top - dy / pan.scale
      draw()
    }
    function finish(e: Event) {
      if ('pointerId' in e && e.pointerId !== pressed) return
      const click = pan && !pan.secondary && !pan.moved && e.type === 'pointerup'
      if (pan) svg.style.removeProperty('cursor')
      pan = null
      pressed = null
      if (click) clear.current?.()
    }
    function contextMenu(e: MouseEvent) {
      if (e.button === 2) e.preventDefault()
    }
    function reset(e: MouseEvent) {
      if (!blank(e.target) || pressed !== null) return
      left = x
      top = y
      zoom = 1
      draw()
    }
    svg.addEventListener('wheel', wheel, { passive: false })
    svg.addEventListener('pointerdown', down, true)
    svg.addEventListener('pointermove', move)
    svg.addEventListener('dblclick', reset)
    svg.addEventListener('contextmenu', contextMenu)
    window.addEventListener('pointerup', finish, true)
    window.addEventListener('pointercancel', finish, true)
    window.addEventListener('blur', finish)
    return () => {
      svg.removeEventListener('wheel', wheel)
      svg.removeEventListener('pointerdown', down, true)
      svg.removeEventListener('pointermove', move)
      svg.removeEventListener('dblclick', reset)
      svg.removeEventListener('contextmenu', contextMenu)
      window.removeEventListener('pointerup', finish, true)
      window.removeEventListener('pointercancel', finish, true)
      window.removeEventListener('blur', finish)
      if (pan) svg.style.removeProperty('cursor')
    }
  }, [fit, enabled])
  return ref
}
