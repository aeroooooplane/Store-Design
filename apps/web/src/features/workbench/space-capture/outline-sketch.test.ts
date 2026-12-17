import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import canvasHtml from './outline-sketch.html?raw'
import type { SpaceSketch } from './space-sketch.ts'

const rectangle: SpaceSketch['points'] = [
  [0, 0],
  [8000, 0],
  [8000, 6000],
  [0, 6000],
]

function mountCanvas(overrides: Partial<SpaceSketch> = {}) {
  const doc = new DOMParser().parseFromString(canvasHtml, 'text/html')
  const svg = doc.querySelector('svg')!
  const script = doc.querySelector('body script')?.textContent
  if (!script) throw Error('Canvas script is missing')
  const frame = Object.assign(new EventTarget(), { parent: window })
  Object.defineProperties(svg, {
    clientWidth: { value: 800 },
    clientHeight: { value: 600 },
    setPointerCapture: { value: vi.fn() },
  })
  runInNewContext(script, {
    document: doc,
    window: frame,
    ResizeObserver: class {
      observe() {}
    },
    structuredClone,
    URL: {
      createObjectURL: () => 'blob:trace',
      revokeObjectURL: vi.fn(),
    },
  })
  const state: SpaceSketch = {
    shop: 'side_hall',
    closed: true,
    points: rectangle,
    height: 3200,
    columns: [],
    openings: [],
    edge: 0,
    mainEdge: -1,
    ...overrides,
  }
  const submit = vi.fn<(message: { type: string; state: SpaceSketch }) => void>()
  const port: {
    postMessage: typeof submit
    onmessage?: (event: { data: unknown }) => void
  } = { postMessage: submit }
  const message = Object.assign(new Event('message'), {
    source: window,
    data: { type: 'store-space-capture', state, fixedObstacles: [] },
    ports: [port],
  })
  frame.dispatchEvent(message)
  const grid = doc.querySelector('#space-entry-grid')!
  const anchorX = Number(grid.getAttribute('x'))
  const anchorY = Number(grid.getAttribute('y'))
  const scale = Number(grid.getAttribute('width')) / 100
  function pointer(type: string, x: number, y: number, target: Element = svg, altKey = false) {
    const event = new MouseEvent(type, {
      clientX: anchorX + x * scale,
      clientY: anchorY + y * scale,
      bubbles: true,
      altKey,
    })
    target.dispatchEvent(Object.assign(event, { pointerId: 1, pointerType: 'mouse' }))
  }
  function save() {
    doc.querySelector<HTMLButtonElement>('[data-action="next"]')!.click()
    return submit.mock.lastCall?.[0].state
  }
  return {
    pointer,
    send: (data: unknown) => port.onmessage!({ data }),
    doc,
    at: (x: number, y: number) => [anchorX + x * scale, anchorY + y * scale],
    save,
    snap: () => doc.querySelector('.column-wall-snap'),
    alt: (held: boolean) =>
      frame.dispatchEvent(
        new KeyboardEvent(held ? 'keydown' : 'keyup', { key: 'Alt', altKey: held }),
      ),
    click: (selector: string) => doc.querySelector<HTMLButtonElement>(selector)!.click(),
    saved: () => save()?.columns,
  }
}

it('keeps the underlay at the reviewed millimetres per pixel through changes of viewport scale', () => {
  const canvas = mountCanvas()
  canvas.send({
    type: 'trace-plan',
    image: new Blob(),
    calibration: { mmPerPixel: 2.5, originPx: [650, 500], imageSizePx: [4000, 3000] },
    footprintSizeMm: [6000, 4500],
  })
  const image = canvas.doc.querySelector('[data-trace-layer] image')!
  const projected = (element: Element, attribute: string) => Number(element.getAttribute(attribute))
  function measured() {
    const first = canvas.doc.querySelector('[data-node-mark="0"]')!
    const second = canvas.doc.querySelector('[data-node-mark="1"]')!
    const scale = (projected(second, 'cx') - projected(first, 'cx')) / 8000
    return {
      width: projected(image, 'width') / scale,
      depth: projected(image, 'height') / scale,
      footprintX: (projected(image, 'x') - projected(first, 'cx')) / scale + 650 * 2.5,
      footprintY: (projected(image, 'y') - projected(first, 'cy')) / scale + 500 * 2.5,
    }
  }
  const check = () => {
    expect(measured().width).toBeCloseTo(10_000)
    expect(measured().depth).toBeCloseTo(7500)
    expect(measured().footprintX).toBeCloseTo(1000)
    expect(measured().footprintY).toBeCloseTo(750)
  }
  check()
  const before = projected(image, 'width')
  canvas.pointer('dblclick', 4000, 3000)
  expect(projected(image, 'width')).not.toBe(before)
  check()
})

describe('grid lock in the captured space', () => {
  const ortho = '[data-action="ortho"]'
  const lock = '[data-action="grid-lock"]'

  it('starts with both tools enabled and draws to the visible grid intersections', () => {
    const canvas = mountCanvas({ closed: false, points: [] })
    const orthoButton = canvas.doc.querySelector(ortho)!
    expect(orthoButton.getAttribute('aria-pressed')).toBe('true')
    expect(orthoButton.nextElementSibling?.getAttribute('aria-pressed')).toBe('true')
    canvas.pointer('pointermove', 123, 236)
    const preview = canvas.doc.querySelector('.trace-target')!
    const [x, y] = canvas.at(100, 200)
    expect(Number(preview.getAttribute('cx'))).toBeCloseTo(x!)
    expect(Number(preview.getAttribute('cy'))).toBeCloseTo(y!)
    canvas.pointer('click', 123, 236)
    canvas.pointer('click', 1269, 518)
    canvas.pointer('click', 1389, 1410)
    canvas.pointer('click', 124, 1319)
    canvas.click('[data-action="next"]')
    expect(canvas.save()?.points).toEqual([
      [100, 200],
      [1300, 200],
      [1300, 1400],
      [100, 1400],
    ])
  })

  it('has independent toggles and keeps their state across outline undo', () => {
    const canvas = mountCanvas({ closed: false, points: [] })
    canvas.click(ortho)
    canvas.pointer('click', 123, 236)
    canvas.pointer('click', 1269, 518)
    canvas.click(lock)
    canvas.click('[data-action="undo"]')
    expect(canvas.doc.querySelector(ortho)?.getAttribute('aria-pressed')).toBe('false')
    expect(canvas.doc.querySelector(lock)?.getAttribute('aria-pressed')).toBe('false')
    canvas.pointer('click', 1269, 518)
    canvas.pointer('click', 193, 1396)
    canvas.click('[data-action="next"]')
    expect(canvas.save()?.points).toEqual([
      [100, 200],
      [1269, 518],
      [193, 1396],
    ])
  })

  it('snaps only the edited vertex and preserves the saved coordinates of other vertices', () => {
    const canvas = mountCanvas({ points: [[137, 163], ...rectangle.slice(1)] })
    canvas.pointer('pointerdown', 137, 163, canvas.doc.querySelector('[data-vertex="0"]')!)
    canvas.pointer('pointermove', 381, 527)
    canvas.pointer('pointerup', 381, 527)
    expect(canvas.save()?.points).toEqual([[400, 500], ...rectangle.slice(1)])
  })

  it('places a column at the visible grid intersection away from walls', () => {
    const canvas = mountCanvas()
    canvas.click('[data-column-kind="circle"]')
    canvas.pointer('pointermove', 2236, 1648)
    canvas.pointer('click', 2236, 1648)
    expect(canvas.saved()).toEqual([{ kind: 'circle', x: 2200, y: 1600, width: 600, depth: 600 }])
  })
})

describe('column rotation in the captured space', () => {
  const column = { kind: 'square' as const, x: 4000, y: 1600, width: 900, depth: 500 }
  const angle = (canvas: ReturnType<typeof mountCanvas>) =>
    canvas.doc.querySelector<HTMLInputElement>('[data-column-angle]')!
  function select(canvas: ReturnType<typeof mountCanvas>) {
    canvas.pointer(
      'pointerdown',
      column.x,
      column.y,
      canvas.doc.querySelector('[data-column="0"]')!,
    )
    canvas.pointer('pointerup', column.x, column.y)
  }

  it('rotates around the original center, with a single undo and redo for the drag', () => {
    const canvas = mountCanvas({ columns: [column] })
    select(canvas)
    const shape = () => canvas.doc.querySelector('[data-column="0"]')!.getAttribute('points')
    const before = shape()
    canvas.pointer(
      'pointerdown',
      column.x,
      1080,
      canvas.doc.querySelector('[data-column-rotate="0"]')!,
    )
    canvas.pointer('pointermove', 4400, 1200)
    expect(angle(canvas).value).toBe('45')
    canvas.pointer('pointermove', 4500, column.y)
    canvas.pointer('pointerup', 4500, column.y)
    expect(angle(canvas).value).toBe('90')
    expect(shape()).not.toBe(before)
    canvas.click('[data-action="undo"]')
    expect(angle(canvas).value).toBe('0')
    expect(shape()).toBe(before)
    canvas.click('[data-action="redo"]')
    expect(angle(canvas).value).toBe('90')
    expect(canvas.saved()).toEqual([{ ...column, rotation: 90 }])
  })

  it('rejects a colliding angle and normalizes a valid negative angle', () => {
    const other = { kind: 'circle' as const, x: 4000, y: 2090, width: 180, depth: 180 }
    const canvas = mountCanvas({ columns: [column, other] })
    select(canvas)
    angle(canvas).value = '90'
    angle(canvas).dispatchEvent(new Event('blur'))
    expect(angle(canvas).value).toBe('0')
    expect(canvas.doc.body.textContent).toContain('旋转后会与其他柱子重叠')
    angle(canvas).value = '-15.5'
    angle(canvas).dispatchEvent(new Event('blur'))
    expect(angle(canvas).value).toBe('344.5')
    expect(canvas.saved()).toEqual([{ ...column, rotation: 344.5 }, other])
  })

  it('snaps the rotated corner to the wall when moving the column', () => {
    const canvas = mountCanvas({ columns: [{ ...column, rotation: 45 }] })
    canvas.pointer(
      'pointerdown',
      column.x,
      column.y,
      canvas.doc.querySelector('[data-column="0"]')!,
    )
    canvas.pointer('pointermove', column.x, 530)
    expect(canvas.snap()).not.toBeNull()
    canvas.pointer('pointerup', column.x, 530)
    const [snapped] = canvas.saved()!
    expect(snapped).toMatchObject({ x: column.x, rotation: 45 })
    expect(snapped?.y).toBeCloseTo(700 / Math.SQRT2, 6)
  })
})

describe('column wall snap in the captured space', () => {
  it('uses the same column edge position for the preview and the saved square column', () => {
    const canvas = mountCanvas()
    canvas.click('[data-column-kind="square"]')
    canvas.pointer('pointermove', 4000, 360)
    expect(canvas.snap()).not.toBeNull()
    canvas.alt(true)
    expect(canvas.snap()).toBeNull()
    canvas.alt(false)
    expect(canvas.snap()).not.toBeNull()

    canvas.pointer('click', 4000, 360)
    expect(canvas.saved()).toEqual([{ kind: 'square', x: 4000, y: 300, width: 600, depth: 600 }])
  })

  it('skips complete and partial openings, and still snaps a circle to the outside wall face', () => {
    const canvas = mountCanvas({
      openings: [{ mode: 'partial', start: 3000, width: 2000 }, null, { mode: 'full' }, null],
    })
    canvas.click('[data-column-kind="circle"]')
    canvas.pointer('pointermove', 4000, 360)
    expect(canvas.snap()).toBeNull()
    canvas.pointer('pointermove', 4000, 5660)
    expect(canvas.snap()).toBeNull()
    canvas.pointer('pointermove', 1800, -360)
    expect(canvas.snap()).not.toBeNull()

    canvas.pointer('click', 1800, -360)
    expect(canvas.saved()).toEqual([{ kind: 'circle', x: 1800, y: -300, width: 600, depth: 600 }])
  })

  it('lets an existing column drag and release with Alt for free placement when grid lock is off', () => {
    const column = { kind: 'circle' as const, x: 4000, y: 1000, width: 600, depth: 600 }
    const canvas = mountCanvas({ columns: [column] })
    canvas.click('[data-action="grid-lock"]')
    canvas.pointer(
      'pointerdown',
      column.x,
      column.y,
      canvas.doc.querySelector('[data-column="0"]')!,
    )
    canvas.pointer('pointermove', 4000, 350)
    expect(canvas.snap()).not.toBeNull()
    canvas.alt(true)
    expect(canvas.snap()).toBeNull()
    canvas.alt(false)
    expect(canvas.snap()).not.toBeNull()
    canvas.alt(true)
    canvas.pointer('pointerup', 4000, 350, undefined, true)
    expect(canvas.saved()).toEqual([{ ...column, y: 350 }])
  })

  it('touches a diagonal wall with the square corner without rotating the column', () => {
    const canvas = mountCanvas({
      points: [
        [0, 0],
        [8000, 0],
        [0, 8000],
      ],
    })
    canvas.click('[data-column-kind="square"]')
    canvas.pointer('click', 3600, 3900)
    const saved = canvas.saved()?.[0]
    expect(saved?.x).toBeCloseTo(3550)
    expect(saved?.y).toBeCloseTo(3850)
  })
})

describe('numeric arrow drafts in the space canvas', () => {
  it('steps millimetres by ten and commits height only on blur', () => {
    const canvas = mountCanvas()
    const field = canvas.doc.querySelector<HTMLInputElement>('[data-setting="height"]')!
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      field.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
    }
    press('ArrowUp')
    expect(field.value).toBe('3210')
    // Saving through the canvas still sees its previous geometry while the draft is active.
    expect(canvas.doc.querySelector<HTMLButtonElement>('[data-action="undo"]')!.disabled).toBe(true)
    field.dispatchEvent(new Event('blur'))
    expect(canvas.save()?.height).toBe(3210)
    field.value = '20000'
    press('ArrowUp')
    expect(field.value).toBe('20000')
    field.value = ''
    press('ArrowDown')
    expect(field.value).toBe('1500')
  })
  it('preserves the angle unit and one tenth degree without early geometry writes', () => {
    const canvas = mountCanvas({
      columns: [{ kind: 'square', x: 2000, y: 2000, width: 500, depth: 600 }],
    })
    canvas.pointer('pointerdown', 2200, 2200, canvas.doc.querySelector('[data-column="0"]')!)
    canvas.pointer('pointerup', 2200, 2200)
    const field = canvas.doc.querySelector<HTMLInputElement>('[data-column-angle]')!
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
    )
    expect(field.value).toBe('0.1')
    expect(canvas.doc.querySelector<HTMLButtonElement>('[data-action="undo"]')!.disabled).toBe(true)
    field.dispatchEvent(new Event('blur'))
    expect(canvas.saved()?.[0]?.rotation).toBe(0.1)
  })
})

it.each([
  '[data-setting="height"]',
  '[data-edge-length]',
  '[data-opening-value="start"]',
  '[data-opening-value="width"]',
  '[data-column-value="width"]',
  '[data-column-value="depth"]',
  '[data-column-angle]',
])('cancels an arrow draft in %s before a later blur', (selector) => {
  const canvas = mountCanvas({
    columns: [{ kind: 'square', x: 2000, y: 2000, width: 500, depth: 600 }],
    openings: [{ mode: 'partial', start: 100, width: 1000 }],
  })
  const before = canvas.save()
  if (selector.includes('column')) {
    canvas.pointer('pointerdown', 2200, 2200, canvas.doc.querySelector('[data-column="0"]')!)
    canvas.pointer('pointerup', 2200, 2200)
  }
  const field = canvas.doc.querySelector<HTMLInputElement>(selector)!
  const original = field.value
  field.dispatchEvent(new Event('focus'))
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
  )
  expect(field.value).not.toBe(original)
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  expect(field.value).toBe(original)
  // A later outside click must not apply the cancelled geometry.
  field.dispatchEvent(new Event('blur'))
  expect(canvas.doc.querySelector<HTMLButtonElement>('[data-action="undo"]')!.disabled).toBe(true)
  expect(canvas.save()).toEqual(before)
})
