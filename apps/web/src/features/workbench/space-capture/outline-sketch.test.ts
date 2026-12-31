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
  function pointer(
    type: string,
    x: number,
    y: number,
    target: Element = svg,
    altKey = false,
    button = 0,
  ) {
    const event = new MouseEvent(type, {
      clientX: anchorX + x * scale,
      clientY: anchorY + y * scale,
      bubbles: true,
      button,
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

describe('perpendicular edge length snapping', () => {
  const points: SpaceSketch['points'] = [
    [0, 0],
    [6021, 0],
    [6021, 4074],
    [0, 4074],
  ]
  function pull(index: number, x: number, y: number, dx: number, dy: number, outline = points) {
    const canvas = mountCanvas({ points: outline })
    const edge = canvas.doc.querySelector('[data-mark-edge="' + index + '"]')!
    Object.assign(edge, { setPointerCapture: vi.fn() })
    canvas.pointer('pointerdown', x, y, edge)
    canvas.pointer('pointermove', x + dx, y + dy)
    canvas.pointer('pointerup', x + dx, y + dy)
    return canvas
  }
  it('rounds the resulting width on both sides, preserving the opposite edge and undo', () => {
    const canvas = pull(1, 6021, 2000, 100, 0)
    const expected = [
      [0, 0],
      [6100, 0],
      [6100, 4074],
      [0, 4074],
    ]
    expect(canvas.save()?.points).toEqual(expected)
    canvas.send({ type: 'submission-finished' })
    canvas.click('[data-action="undo"]')
    expect(canvas.save()?.points).toEqual(points)
    canvas.send({ type: 'submission-finished' })
    canvas.click('[data-action="redo"]')
    expect(canvas.save()?.points).toEqual(expected)
    expect(pull(3, 0, 2000, 100, 0).save()?.points[0]).toEqual([121, 0])
  })
  it('rounds the depth and leaves a small click alone', () => {
    expect(pull(0, 3000, 0, 0, 74).save()?.points.slice(0, 2)).toEqual([
      [0, 74],
      [6021, 74],
    ])
    expect(pull(2, 3000, 4074, 0, 1).save()?.points).toEqual(points)
  })
  it('uses a perpendicular side without straightening a sloping neighbor', () => {
    const trapezoid: SpaceSketch['points'] = [
      [0, 0],
      [6021, 0],
      [5021, 4074],
      [0, 4074],
    ]
    const next = pull(0, 3000, 0, 0, 74, trapezoid).save()!.points
    expect(next[0]).toEqual([0, 74])
    expect(next[1]![0]).toBeCloseTo(6021 - (1000 * 74) / 4074)
  })
  it('shows the same half-millimetre length in the drawing and field', () => {
    const canvas = mountCanvas({
      points: [
        [0, 0],
        [6021.5, 0],
        [6021.5, 4074],
        [0, 4074],
      ],
    })
    expect(canvas.doc.querySelector<HTMLInputElement>('[data-edge-length]')!.value).toBe('6022')
    const labels = Array.from(canvas.doc.querySelectorAll('svg text'), (el) => el.textContent)
    expect(labels).toContain('6022')
    expect(labels).not.toContain('6021')
  })
})

describe('画布视图', () => {
  it('滚轮保持鼠标下的落点，平移不改尺寸或撤销记录，双击可恢复', () => {
    const c = mountCanvas()
    const svg = c.doc.querySelector('svg')!
    const grid = c.doc.querySelector('#space-entry-grid')!
    const val = (k: string) => Number(grid.getAttribute(k))
    const x = val('x'),
      y = val('y'),
      s = val('width')
    const wheel = new WheelEvent('wheel', {
      deltaY: -120,
      clientX: 300,
      clientY: 250,
      cancelable: true,
    })
    svg.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)
    expect(val('width')).toBeGreaterThan(s)
    expect((300 - val('x')) / val('width')).toBeCloseTo((300 - x) / s)
    expect((250 - val('y')) / val('width')).toBeCloseTo((250 - y) / s)
    const a = val('x'),
      b = val('y')
    const background = c.doc.querySelector('[data-canvas-background]')!
    c.pointer('pointerdown', 3000, 3000, background)
    c.pointer('pointermove', 4000, 2500)
    c.pointer('pointerup', 4000, 2500)
    expect([val('x'), val('y')]).toEqual([a, b])
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    background.dispatchEvent(menu)
    expect(menu.defaultPrevented).toBe(true)
    c.pointer('pointerdown', 3000, 3000, background, false, 2)
    c.pointer('pointermove', 4000, 2500)
    c.pointer('pointerup', 4000, 2500)
    expect(val('x') - a).toBeCloseTo(s * 10, 0)
    expect(val('y') - b).toBeCloseTo(-s * 5, 0)
    expect(c.doc.querySelector<HTMLButtonElement>('[data-action="undo"]')!.disabled).toBe(true)
    c.pointer('dblclick', 4000, 3000)
    expect(val('width')).toBeCloseTo(s * 0.86)
    expect(c.save()?.points).toEqual(rectangle)
  })
  it('缩放后仍按实际毫米移动墙边，不回弹或抢占拖动', () => {
    const c = mountCanvas()
    const svg = c.doc.querySelector('svg')!
    const grid = c.doc.querySelector('#space-entry-grid')!
    const width = () => Number(grid.getAttribute('width'))
    svg.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, clientX: 600, clientY: 300 }))
    const zoom = width()
    const edge = c.doc.querySelector('[data-mark-edge="1"]')!
    Object.assign(edge, { setPointerCapture: vi.fn() })
    const move = (type: string, x: number, target: Element = svg) =>
      target.dispatchEvent(
        Object.assign(
          new MouseEvent(type, {
            bubbles: true,
            clientX: Number(grid.getAttribute('x')) + (x * zoom) / 100,
            clientY: 300,
          }),
          { pointerId: 2 },
        ),
      )
    move('pointerdown', 8000, edge)
    move('pointermove', 7500)
    move('pointerup', 7500)
    expect(width()).toBeCloseTo(zoom)
    expect(c.save()?.points[1]?.[0]).toBe(7500)
  })
})
