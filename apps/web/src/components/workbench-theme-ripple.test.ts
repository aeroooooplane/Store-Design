// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startWorkbenchThemeRipple } from './workbench-theme-ripple.ts'

const marker = 'data-workbench-theme-ripple'
const clipProperty = '--workbench-theme-ripple-clip'

function setup(reduce = false) {
  let time = 0
  let frame: FrameRequestCallback | undefined
  let resolveReady!: () => void
  let rejectReady!: (reason: Error) => void
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })
  const finished = new Promise<void>(() => {})
  const skipTransition = vi.fn()
  const start = vi.fn<(update: () => void) => object>()
  const toggle = document.createElement('button')
  vi.spyOn(toggle, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 36, 36))
  const activate = vi.spyOn(toggle, 'click')
  const capture = vi.fn()
  const settle = vi.fn()
  vi.stubGlobal('CSS', { supports: () => true })
  vi.stubGlobal('matchMedia', () => ({
    matches: reduce,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {
    frame = undefined
  })
  start.mockImplementation((update) => {
    update()
    return { ready, finished, updateCallbackDone: Promise.resolve(), skipTransition }
  })
  const original = Object.getOwnPropertyDescriptor(document, 'startViewTransition')
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })

  return {
    start,
    capture,
    activate,
    settle,
    skipTransition,
    ready: { promise: ready, resolve: resolveReady, reject: rejectReady },
    animation: startWorkbenchThemeRipple(toggle, capture, settle),
    tick(next: number) {
      time = next
      frame?.(time)
    },
    restore() {
      if (original) {
        Object.defineProperty(document, 'startViewTransition', original)
      } else {
        Reflect.deleteProperty(document, 'startViewTransition')
      }
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('workbench theme ripple', () => {
  it('keeps a second, overlapping wave and settles 500ms after the last click', async () => {
    const test = setup()
    const root = document.documentElement
    try {
      expect(test.capture).toHaveBeenCalledOnce()
      test.ready.resolve()
      await test.ready.promise
      test.tick(100)
      expect(root.style.getPropertyValue(clipProperty).match(/a(?=\d)/g)).toHaveLength(2)
      test.animation?.pulse()
      test.tick(200)
      expect(root.style.getPropertyValue(clipProperty).match(/a(?=\d)/g)).toHaveLength(4)
      expect(test.start).toHaveBeenCalledOnce()

      test.tick(500)
      expect(root.style.getPropertyValue(clipProperty)).toContain('M0 0H')
      expect(root.hasAttribute(marker)).toBe(true)
      expect(test.settle).not.toHaveBeenCalled()

      test.tick(599)
      expect(root.hasAttribute(marker)).toBe(true)
      test.tick(600)
      expect(root.hasAttribute(marker)).toBe(false)
      expect(root.style.getPropertyValue(clipProperty)).toBe('')
      expect(test.settle).toHaveBeenCalledOnce()
    } finally {
      test.animation?.cancel()
      test.restore()
    }
  })

  it('clears rejected transitions and applies the latest requested theme', async () => {
    const test = setup()
    try {
      test.ready.reject(new Error('view changed before capture'))
      await test.ready.promise.catch(() => {})
      expect(test.settle).toHaveBeenCalledOnce()
      expect(test.skipTransition).toHaveBeenCalledOnce()
      expect(document.documentElement.hasAttribute(marker)).toBe(false)
    } finally {
      test.animation?.cancel()
      test.restore()
    }
  })

  it('forwards only clicks on the switch during the viewport snapshot', () => {
    const test = setup()
    const click = (x: number, detail = 1) =>
      document.documentElement.dispatchEvent(
        new MouseEvent('click', { bubbles: true, clientX: x, clientY: 60, detail }),
      )
    try {
      click(20)
      click(115, 0)
      expect(test.activate).not.toHaveBeenCalled()
      click(115)
      expect(test.activate).toHaveBeenCalledOnce()
      test.animation?.cancel()
      click(115)
      expect(test.activate).toHaveBeenCalledOnce()
    } finally {
      test.animation?.cancel()
      test.restore()
    }
  })

  it('does not delay a click received just after capture behind a click received before it', async () => {
    const test = setup()
    try {
      test.tick(20)
      test.animation?.pulse()
      test.tick(30)
      test.ready.resolve()
      await test.ready.promise
      test.tick(32)
      test.animation?.pulse()
      test.tick(532)
      expect(test.settle).toHaveBeenCalledOnce()
    } finally {
      test.animation?.cancel()
      test.restore()
    }
  })

  it('leaves the immediate theme path available with reduced motion', () => {
    const test = setup(true)
    try {
      expect(test.animation).toBeUndefined()
      expect(test.start).not.toHaveBeenCalled()
    } finally {
      test.restore()
    }
  })
})
