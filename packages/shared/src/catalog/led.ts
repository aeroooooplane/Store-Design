import type { LayoutItem, Fixture } from '../schemas/layout.ts'
import type { Space } from '../schemas/space.ts'
import { modelWithinBoundary } from '../placement/index.ts'
import type { ShopType } from '../enums.ts'
import { wallSegments } from '../scene/walls.ts'
import { fixtureOutline, fixtureOutlineFaces } from '../fixtures/outline.ts'
import {
  distance,
  closestPointOnSegment,
  polygonInsidePolygon,
  polygonOverlapsObb,
  placedBox,
  polygonIntersectionArea,
} from '../geometry/index.ts'
import type { Point } from '../geometry/types.ts'
export type Led = NonNullable<LayoutItem['led']>
export type LedFace = {
  host: string | null
  face: string
  name: string
  length: number
  height: number
  corner: number
  arc: boolean
  at: (u: number) => Point
  outline?: Point[]
}
const eps = 0.00001
const dot = (p: Point, q: Point) => p[0] * q[0] + p[1] * q[1]
const sub = (p: Point, q: Point): Point => [p[0] - q[0], p[1] - q[1]]
const norm = (a: Point, b: Point): Point => {
  const d = distance(a, b) || 1
  return [(a[1] - b[1]) / d, (b[0] - a[0]) / d]
}
export function ledBand(path: readonly Point[]) {
  // 100 mm into the wall, shared mitre where two panels meet.
  const back = path.map(([x, y], i): Point => {
    const a = norm(path[Math.max(0, i - 1)]!, path[i]!),
      b = norm(path[i]!, path[Math.min(path.length - 1, i + 1)]!)
    const k = 0.1 / Math.max(0.1, 1 + dot(a, b))
    return [x - k * (a[0] + b[0]), y - k * (a[1] + b[1])]
  })
  return [...path, ...back.reverse()]
}
function run(
  host: string | null,
  face: string,
  name: string,
  height: number,
  a: Point,
  b: Point,
  normal: Point,
): LedFace {
  if (dot(norm(a, b), normal) < 0) [a, b] = [b, a]
  const length = distance(a, b)
  return {
    host,
    face,
    name,
    length,
    height,
    corner: 0,
    arc: false,
    at: (u) => [a[0] + ((b[0] - a[0]) * u) / length, a[1] + ((b[1] - a[1]) * u) / length],
  }
}
// Arc bases store two opposite concentric runs. Recover the actual radius instead of adding chords.
function curved(p: Point[], host: string, name: string, height: number): LedFace[] | null {
  const n = p.length / 2
  if (!Number.isInteger(n) || n < 5) return null
  const a = p[0]!,
    b = p[Math.floor(n / 2)]!,
    c = p[n - 1]!,
    [x, y] = sub(b, a),
    [u, v] = sub(c, a)
  const det = 2 * (x * v - y * u)
  if (Math.abs(det) < 1e-9) return null
  const m = x * x + y * y,
    q = u * u + v * v
  const center: Point = [a[0] + (v * m - y * q) / det, a[1] + (x * q - u * m) / det]
  const r = distance(center, a),
    other = distance(center, p[n]!)
  if (Math.abs(r - other) < 0.09999) return null
  const angle = (pt: Point) => Math.atan2(pt[1] - center[1], pt[0] - center[0])
  const result: LedFace[] = []
  for (const [j, radius] of [r, other].entries()) {
    const pts = p.slice(j * n, (j + 1) * n)
    if (
      pts.some(
        (pt, i) =>
          Math.abs(distance(pt, center) - radius) > 0.0001 ||
          Math.abs(distance(pt, p[p.length - 1 - i - j * n]!) - Math.abs(r - other)) > 0.0001,
      )
    )
      return null
    const outer = radius === Math.max(r, other),
      sign = outer ? -1 : 1
    const delta = (pt: Point, last: Point) =>
      Math.atan2(Math.sin(angle(pt) - angle(last)), Math.cos(angle(pt) - angle(last)))
    if (delta(pts[1]!, pts[0]!) * sign < 0) pts.reverse()
    let sweep = 0
    for (let i = 1; i < n; i++) {
      const step = sign * delta(pts[i]!, pts[i - 1]!)
      if (step <= 0 || step > 0.36) return null
      sweep += step
    }
    const start = angle(pts[0]!)
    result.push({
      host,
      name: name + (outer ? ' · 外凸弧' : ' · 内凹弧'),
      face: 'arc' + j,
      corner: 0,
      height,
      length: radius * sweep,
      arc: true,
      at: (t) => [
        center[0] + radius * Math.cos(start + (sign * t) / radius),
        center[1] + radius * Math.sin(start + (sign * t) / radius),
      ],
    })
  }
  return result
}
function withCorners(runs: LedFace[]) {
  const result = runs.filter((f) => f.length >= 0.16 - eps)
  for (const a of result.slice()) {
    const b = runs.find(
      (f) => f !== a && f.length >= 0.16 - eps && distance(f.at(0), a.at(a.length)) < eps,
    )
    if (!b) continue
    const na = norm(a.at(0), a.at(a.length)),
      nb = norm(b.at(0), b.at(b.length))
    if (Math.abs(dot(na, nb)) > 0.98) continue
    const outer = dot(na, sub(b.at(b.length), b.at(0))) < 0
    result.push({
      ...a,
      face: a.face + '-' + b.face,
      name: a.name + ' ↔ ' + b.name.split(' · ').at(-1) + (outer ? '（外凸）' : '（内凹）'),
      length: a.length + b.length,
      corner: a.length,
      at: (u) => (u <= a.length ? a.at(u) : b.at(u - a.length)),
    })
  }
  return result
}
// Older projects have no door collection. A passage interrupts both sides of a wall base.
type DoorOpening = {
  fixtureId: string | null
  edge: number
  offset: number
  width: number
  kind?: string
  hinge?: 'left' | 'right'
  leaves?: number
}
function openings(layout?: object): readonly DoorOpening[] {
  return (layout as { doors?: DoorOpening[] } | undefined)?.doors ?? []
}
// The hinge side must also clear the leaf and handle swept by the door.
function jamb(d: DoorOpening, length: number) {
  const margin = d.kind === 'access' ? 0.004 : 0.055
  // A single leaf sweeps slightly beyond the free jamb, including the 3° chord envelope.
  const free = d.hinge ? Math.hypot(d.width, margin) / Math.cos(Math.PI / 120) - d.width + 0.001 : 0
  const left = d.leaves === 2 || d.hinge === 'left' ? margin : free
  const right = d.leaves === 2 || d.hinge === 'right' ? margin : free
  return [Math.max(0, d.offset - left), Math.min(length, d.offset + d.width + right)] as const
}
function splitAtDoors(face: LedFace, runs: LedFace[], doors: readonly DoorOpening[]) {
  let spans: (readonly [number, number])[] = [[0, face.length]]
  for (const door of doors) {
    if (door.fixtureId !== face.host) continue
    const source = runs.find((r) => r.face === 'f' + door.edge)
    if (!source || (source !== face && door.kind === 'access')) continue
    const [start, end] = jamb(door, source.length)
    const a = source.at(start),
      b = source.at(end)
    const x = ledAt(face, a),
      y = ledAt(face, b)
    if (source !== face && dot(x.normal, norm(a, b)) > -0.999) continue
    const lo = Math.min(x.at, y.at),
      hi = Math.max(x.at, y.at)
    if (hi - lo < eps) continue
    spans = spans
      .flatMap(([s, e]) =>
        hi <= s || lo >= e
          ? [[s, e] as const]
          : [[s, Math.min(lo, e)] as const, [Math.max(hi, s), e] as const],
      )
      .filter(([s, e]) => e - s >= 0.16 - eps)
  }
  return spans.map(([s, e], i) =>
    s === 0 && e === face.length
      ? face
      : {
          ...face,
          face: face.face + 's' + i,
          name: face.name + ' · 段 ' + (i + 1),
          length: e - s,
          at: (u: number) => face.at(u + s),
        },
  )
}
export function baseLedFaces(f: Fixture, index = 0, layout?: object) {
  const p = fixtureOutline(f),
    name = '基层 ' + (index + 1)
  const arc = curved(p, f.id, name, f.h)
  if (arc) return arc
  const runs = fixtureOutlineFaces(p).map(({ a, b, index: i, outward }) => ({
    ...run(f.id, 'f' + i, name + ' · 面 ' + (i + 1), f.h, a, b, outward),
    outline: p,
  }))
  return withCorners(runs.flatMap((r) => splitAtDoors(r, runs, openings(layout))))
}
export function ledFaces(
  space: Space,
  fixtures: readonly Fixture[],
  shop: ShopType = space.shopType ?? 'side_hall',
  layout?: object,
) {
  const glazing = (space as Space & { glassEdges?: Space['openEdges'] }).glassEdges
  const doors = openings(layout)
  const wallEdges = fixtureOutlineFaces(space.boundary)
  const cuts = doors.flatMap((d) => {
    if (d.fixtureId !== null) return []
    const edge = wallEdges.find((e) => e.index === d.edge)
    if (!edge) return []
    const { a, b, outward } = edge
    const line = run(null, '', '', space.height, a, b, [-outward[0], -outward[1]])
    const [start, end] = jamb(d, line.length)
    return [
      {
        a: [...line.at(start)] as [number, number],
        b: [...line.at(end)] as [number, number],
      },
    ]
  })
  const solid =
    glazing?.length || cuts.length
      ? { ...space, openEdges: [...space.openEdges, ...(glazing ?? []), ...cuts] }
      : space
  return [
    ...withCorners(
      wallSegments(solid, shop).map(({ a, b, outward }, i) =>
        run(null, 'w' + i, '原墙 ' + (i + 1), space.height, a, b, [-outward[0], -outward[1]]),
      ),
    ),
    ...fixtures.flatMap((f, i) => baseLedFaces(f, i, layout)),
  ]
}
export const moduleSize = (horizontal: boolean) =>
  horizontal ? ([0.32, 0.16] as const) : ([0.16, 0.32] as const)
export const ledWidth = (led: Led) => led.columns * moduleSize(led.horizontal)[0]
export const ledCount = (span: number, step: number) => Math.floor((span + 1e-8) / step)
const clamp = (v: number, max: number, min = 0) => Math.min(max, Math.max(min, v))
export type LedInput = Partial<
  Pick<Led, 'columns' | 'left' | 'horizontal' | 'fit' | 'offset' | 'rows'>
> & { bottom?: number | undefined }
export function makeLed(
  face: LedFace,
  id: string,
  input: LedInput = {},
  prev?: LayoutItem,
): LayoutItem | null {
  const horizontal = input.horizontal ?? false,
    [w, h] = moduleSize(horizontal)
  const limit = ledCount(face.corner || face.length, w),
    right = face.corner ? ledCount(face.length - face.corner, w) : 0
  if (!limit || !ledCount(face.height, h) || (face.corner && !right)) return null
  const rows = clamp(
    Math.round(input.rows ?? 1.28 / h),
    Math.min(ledCount(face.height, h), ledCount(50, h)),
    1,
  )
  const left = face.corner ? clamp(Math.round(input.left ?? 1.12 / w), limit, 1) : 0
  const columns =
    left +
    clamp(
      Math.round((input.columns ?? (face.corner ? left + 1.12 / w : 2.24 / w)) - left),
      Math.min(face.corner ? right : limit, ledCount(50, w) - left),
      1,
    )
  if (columns <= left || columns > 312 || rows > 312) return null
  const width = columns * w,
    offset = Math.max(
      0,
      face.corner
        ? face.corner - left * w
        : clamp(input.offset ?? (face.length - width) / 2, face.length - width),
    )
  const steps = face.arc ? Math.min(256, Math.max(32, Math.ceil(width / 0.04))) : 1
  const path: Led['path'] = (
    face.corner
      ? [offset, face.corner, offset + width]
      : Array.from({ length: steps + 1 }, (_, i) => offset + (width * i) / steps)
  ).map((u) => [...face.at(u)])
  const ring = ledBand(path)
  if (face.outline && !polygonInsidePolygon(ring, face.outline, 1e-6)) return null
  const xs = ring.map((p) => p[0]),
    zs = ring.map((p) => p[1])
  const x = Math.min(...xs),
    z = Math.min(...zs),
    dx = Math.max(...xs) - x,
    dz = Math.max(...zs) - z
  if (Math.max(dx, dz) > 50) return null
  return {
    id,
    assetId: null,
    function: 'screen',
    name: 'LED 屏',
    cx: x + dx / 2,
    cz: z + dz / 2,
    w: dx,
    d: dz,
    h: rows * h,
    rotation: 0,
    mount: 'embedded',
    locked: prev?.locked ?? false,
    placeholder: false,
    artwork: prev?.artwork,
    elevation: clamp(
      input.bottom ?? (face.height - rows * h) / 2,
      Math.max(0, face.height - rows * h),
    ),
    led: {
      host: face.host,
      face: face.face,
      columns,
      rows,
      left,
      horizontal,
      offset: Math.max(0, offset),
      fit: input.fit ?? 'cover',
      path,
    },
  }
}
export function ledAt(face: LedFace, p: Point) {
  let best = Infinity,
    at = 0,
    normal: Point = [0, 0]
  const steps = face.arc ? 120 : 1
  const samples = face.corner
    ? [0, face.corner, face.length]
    : Array.from({ length: steps + 1 }, (_, i) => (face.length * i) / steps)
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!,
      b = samples[i]!,
      x = face.at(a),
      y = face.at(b),
      q = closestPointOnSegment(p, x, y),
      d = distance(q, p)
    if (d < best) {
      best = d
      at = a + ((b - a) * distance(x, q)) / distance(x, y)
      normal = norm(x, y)
    }
  }
  return { at, gap: best, normal }
}
export function pickLed(
  faces: LedFace[],
  id: string,
  click: { point: Point; normal?: Point; fixtureId?: string; height?: number; onFacade?: boolean },
  prev?: LayoutItem,
) {
  if (click.onFacade) return null
  const hits = faces
    .filter((f) => !f.corner && (!click.fixtureId || click.fixtureId === f.host))
    .map((face) => ({ face, ...ledAt(face, click.point) }))
    .filter((v) => v.gap <= 0.16 && (!click.normal || dot(v.normal, click.normal) > 0.5))
    .sort((a, b) => a.gap - b.gap)
  for (const { at, face } of hits) {
    const initial = makeLed(
      face,
      id,
      {
        ...prev?.led,
        offset: at - (prev?.led ? ledWidth(prev.led) : 2.24) / 2,
        bottom: click.height === undefined ? prev?.elevation : click.height - (prev?.h ?? 1.28) / 2,
      },
      prev,
    )
    if (initial) return initial
  }
  return null
}
export function ledMatches(item: LayoutItem, faces: LedFace[], space?: Space) {
  const l = item.led
  if (!l) return true
  const face = faces.find((f) => f.host === l.host && f.face === l.face)
  const expected = face && makeLed(face, item.id, { ...l, bottom: item.elevation })
  if (!expected?.led) return false
  if (space) {
    if ((item.elevation ?? 0) + item.h > space.height + 0.0005) return false
    if (l.host && !modelWithinBoundary(item, space.boundary)) {
      const band = ledBand(l.path)
      for (let i = 1; i < l.path.length; i++) {
        const a = band[i - 1]!,
          b = band[i]!,
          c = band[band.length - 1 - i]!,
          d = band[band.length - i]!
        const w = Math.max(distance(a, b), distance(c, d)),
          cx = (a[0] + b[0] + c[0] + d[0]) / 4,
          cz = (a[1] + b[1] + c[1] + d[1]) / 4
        const rotation = ((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 360) % 360
        const swap = Math.round(rotation / 90) % 2
        if (
          !modelWithinBoundary(
            { cx, cz, w: swap ? 0.1 : w, d: swap ? w : 0.1, rotation },
            space.boundary,
          )
        )
          return false
      }
    }
  }
  const path = expected.led.path
  return (
    ['w', 'h', 'd', 'cx', 'cz', 'elevation'].every(
      (k) =>
        Math.abs(Number(expected[k as keyof LayoutItem]) - Number(item[k as keyof LayoutItem])) <
        0.001,
    ) &&
    l.columns === expected.led.columns &&
    l.left === expected.led.left &&
    l.rows === expected.led.rows &&
    Math.abs(l.offset - expected.led.offset) < 0.001 &&
    path.length === l.path.length &&
    path.every((p, i) => distance(p, l.path[i]!) < 0.001)
  )
}
type Box = Pick<LayoutItem, 'w' | 'd' | 'cx' | 'cz' | 'led'> & { rotation?: number | undefined }
export function ledOverlap(a: Box, b: Box) {
  if (!a.led) return b.led ? polygonOverlapsObb(ledBand(b.led.path), placedBox(a)) : true
  const ring = ledBand(a.led.path)
  return b.led
    ? polygonIntersectionArea(ring, ledBand(b.led.path)) > 1e-6
    : polygonOverlapsObb(ring, placedBox(b))
}
