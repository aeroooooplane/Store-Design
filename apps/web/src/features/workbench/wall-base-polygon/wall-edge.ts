import type { FixtureOutlineEdit, Point } from '@store/shared'
import { roundM } from '@store/shared'

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const shift = (a: Point, d: Point): Point => [a[0] + d[0], a[1] + d[1]]
const times = (a: Point, t: number): Point => [a[0] * t, a[1] * t]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0]
const grid = (v: number) => roundM(Math.round(v * 20) / 20)
export function edgeAngle(p: readonly Point[], i: number) {
  const [x, z] = minus(p[(i + 1) % p.length]!, p[i]!)
  return Math.round((Math.atan2(z, x) * 1800) / Math.PI) / 10
}

// Keep the midpoint fixed and intersect both adjoining lines, as in space capture.
export function angledEdge(
  p: readonly Point[],
  edge: number,
  angle?: number,
): FixtureOutlineEdit | string {
  const a = p[edge]!,
    b = p[(edge + 1) % p.length]!,
    prev = p[(edge + p.length - 1) % p.length]!,
    next = p[(edge + 2) % p.length]!
  const mid = times(shift(a, b), 0.5),
    left = minus(a, prev),
    right = minus(next, b),
    d = minus(b, a)
  const theta = ((angle ?? Math.round(edgeAngle(p, edge) / 45) * 45) * Math.PI) / 180
  const dir: Point = [Math.cos(theta), Math.sin(theta)]
  function meet(q: Point, s: Point) {
    return shift(mid, times(dir, cross(minus(q, mid), s) / cross(dir, s)))
  }
  if ([left, right].some((s) => Math.abs(cross(dir, s)) < 1e-6 * Math.hypot(...s)))
    return '目标方向与邻边平行，请先调整节点。'
  const first = meet(prev, left),
    last = meet(next, right)
  if (
    dot(minus(first, prev), left) <= 0 ||
    dot(minus(next, last), right) <= 0 ||
    dot(minus(last, first), d) <= 0
  )
    return '角度会使边反向，请调整相邻节点。'
  return { type: 'edge', edge, a: first, b: last }
}

export function dragEdge(
  p: readonly Point[],
  edge: number,
  delta: Point,
  orth: boolean,
  lock: boolean,
): FixtureOutlineEdit {
  const a = p[edge]!,
    b = p[(edge + 1) % p.length]!,
    d = minus(b, a)
  const u = times(d, 1 / Math.hypot(...d)),
    n: Point = [-u[1], u[0]]
  const axis = Math.abs(dot(delta, u)) > Math.abs(dot(delta, n)) ? u : n
  const amount = dot(delta, axis)
  const offset: Point = orth
    ? times(axis, lock ? grid(amount) : amount)
    : lock
      ? [grid(delta[0]), grid(delta[1])]
      : delta
  return { type: 'edge', edge, a: shift(a, offset), b: shift(b, offset) }
}

export function dragVertex(
  p: readonly Point[],
  i: number,
  target: Point,
  orth: boolean,
  lock: boolean,
): Point {
  const [x, z] = target
  const q: [number, number] = lock ? [grid(x), grid(z)] : [x, z]
  if (orth) {
    const start = p[i]!
    const fixed = Math.abs(x - start[0]) > Math.abs(z - start[1]) ? 1 : 0
    q[fixed] = start[fixed]
  }
  return q
}
