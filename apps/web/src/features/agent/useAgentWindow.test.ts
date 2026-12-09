import { act, renderHook, cleanup } from '@testing-library/react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAgentWindow } from './useAgentWindow.ts'

function pointer(x: number, y: number, id = 1) {
  return {
    button: 0,
    currentTarget: {
      setPointerCapture: vi.fn(),
      hasPointerCapture: () => true,
      releasePointerCapture: vi.fn(),
    },
    pointerId: id,
    clientX: x,
    clientY: y,
    preventDefault: vi.fn(),
  } as unknown as ReactPointerEvent
}
function setup() {
  const hook = renderHook(() => useAgentWindow(true))
  const element = document.createElement('div')
  element.getBoundingClientRect = () => new DOMRect(500, 200, 400, 500)
  element.setPointerCapture = vi.fn()
  element.hasPointerCapture = () => true
  element.releasePointerCapture = vi.fn()
  Object.defineProperty(hook.result.current.ref, 'current', { value: element, writable: true })
  return hook.result
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('distinguishes a click from a drag and consumes only the drag click', () => {
  const r = setup()
  act(() => {
    r.current.start(pointer(600, 210))
    r.current.events.onPointerMove(pointer(602, 212))
    r.current.events.onPointerUp(pointer(602, 212))
  })
  expect(r.current.allowClick()).toBe(true)
  act(() => {
    r.current.start(pointer(600, 210))
    r.current.events.onPointerMove(pointer(500, 110))
    r.current.events.onPointerUp(pointer(500, 110))
  })
  expect(r.current.position).toEqual({
    right: window.innerWidth - 800,
    bottom: window.innerHeight - 600,
  })
  expect(r.current.allowClick()).toBe(false)
  expect(r.current.allowClick()).toBe(true)
})
it('clamps dragging within the viewport and ignores unrelated pointers', () => {
  const r = setup()
  act(() => {
    r.current.start(pointer(600, 210))
    r.current.events.onPointerMove(pointer(-9000, -9000, 2))
  })
  expect(r.current.active).toBe(false)
  act(() => r.current.events.onPointerMove(pointer(-9000, -9000)))
  expect(r.current.position).toEqual({
    right: window.innerWidth - 408,
    bottom: window.innerHeight - 508,
  })
  act(() => r.current.events.onPointerCancel(pointer(-9000, -9000)))
  expect(r.current.active).toBe(false)
  const position = r.current.position
  act(() => r.current.events.onPointerMove(pointer(0, 0)))
  expect(r.current.position).toBe(position)
})
it('resizes from the top left with the opposite corner fixed', () => {
  const r = setup()
  act(() => {
    r.current.start(pointer(500, 200), 'nw')
    r.current.events.onPointerMove(pointer(400, 100))
  })
  expect(r.current.size).toEqual({ width: 500, height: 600 })
  expect(r.current.position).toEqual({
    right: window.innerWidth - 900,
    bottom: window.innerHeight - 700,
  })
})
it('keeps a usable minimum size and supports keyboard resizing', () => {
  const r = setup()
  act(() => {
    r.current.start(pointer(900, 700), 'se')
    r.current.events.onPointerMove(pointer(501, 201))
  })
  expect(r.current.size).toEqual({ width: 340, height: 360 })
  act(() => r.current.resizeWithKeyboard(20, -20))
  expect(r.current.size).toEqual({ width: 420, height: 480 })
})
it('brings a moved window back inside a smaller viewport', () => {
  const r = setup()
  act(() => {
    r.current.start(pointer(600, 210))
    r.current.events.onPointerMove(pointer(-1000, -1000))
    r.current.events.onPointerUp(pointer(-1000, -1000))
  })
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(375)
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(650)
  act(() => {
    window.dispatchEvent(new Event('resize'))
  })
  expect(r.current.position).toEqual({ right: 8, bottom: 142 })
})

it('allows keyboard activation immediately after a cancelled drag', () => {
  const r = setup()
  act(() => {
    r.current.start(pointer(600, 210))
    r.current.events.onPointerMove(pointer(500, 110))
    r.current.events.onPointerCancel(pointer(500, 110))
  })
  expect(r.current.allowClick(true)).toBe(true)
  expect(r.current.allowClick()).toBe(true)
})
