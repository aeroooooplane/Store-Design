import * as THREE from 'three'
import { cross, edges, signedArea } from '@store/shared'
import type { Point } from '@store/shared'
import { offsetOutline } from './outline-offset.ts'
import { prism } from './scene-geometry.ts'

const EPS = 1e-8
const pointKey = ([x, z]: Point) => `${x.toFixed(7)},${z.toFixed(7)}`
type Segment = readonly [Point, Point]
const at = ([a, b]: Segment, x: number) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])
const unique = (ns: number[]) =>
  ns.sort((a, b) => a - b).filter((n, i, a) => !i || n - a[i - 1]! > EPS)

/** Union outward edge strips and straight mitres, then subtract the original floor.
 * Sweep bands follow the existing shared polygonIntersectionArea construction: cuts at
 * vertices and edge crossings make each band's vertical endpoints linear and ordered.
 * Narrow notches may close; their overlapping strips still produce only one top surface.
 */
export function contextFloorSolid(
  ring: readonly Point[],
  margin: number,
  bottom: number,
  height: number,
) {
  const boundary = ring.map(([x, z]): [number, number] => [x, z])
  const sign = signedArea(boundary) >= 0 ? 1 : -1
  const outline = offsetOutline(ring, margin)
  // Convex outlines cannot fold over: keep the compact existing triangulation path.
  if (
    ring.every(
      (p, i) =>
        cross(ring[(i + ring.length - 1) % ring.length]!, p, ring[(i + 1) % ring.length]!) * sign >=
        -EPS,
    )
  )
    return prism(outline, bottom, height, [ring])
  const normals = edges(boundary).map(([a, b]): Point => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(sign * (b[1] - a[1]) * margin) / length, (-sign * (b[0] - a[0]) * margin) / length]
  })
  const patches: [number, number][][] = []
  const plus = (p: Point, n: Point): [number, number] => [p[0] + n[0], p[1] + n[1]]
  edges(boundary).forEach(([a, b], i) => {
    patches.push([[...a], [...b], plus(b, normals[i]!), plus(a, normals[i]!)])
    const prev = (i + ring.length - 1) % ring.length
    if (cross(ring[prev]!, a, b) * sign > EPS)
      patches.push([[...a], plus(a, normals[prev]!), [...outline[i]!], plus(a, normals[i]!)])
  })
  const segments: Segment[] = [...edges(boundary), ...patches.flatMap(edges)]
  const cuts = segments.flatMap(([a, b]) => [a[0], b[0]])
  for (let i = 0; i < segments.length; i++) {
    const [a, b] = segments[i]!
    for (const [c, d] of segments.slice(i + 1)) {
      if (
        Math.max(a[0], b[0]) + EPS < Math.min(c[0], d[0]) ||
        Math.max(c[0], d[0]) + EPS < Math.min(a[0], b[0]) ||
        Math.max(a[1], b[1]) + EPS < Math.min(c[1], d[1]) ||
        Math.max(c[1], d[1]) + EPS < Math.min(a[1], b[1])
      )
        continue
      const rx = b[0] - a[0],
        rz = b[1] - a[1],
        sx = d[0] - c[0],
        sz = d[1] - c[1]
      const den = rx * sz - rz * sx
      if (Math.abs(den) < EPS) continue
      const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den
      const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den
      if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) cuts.push(a[0] + t * rx)
    }
  }
  const xs = unique(cuts)
  const cells: { left: number; right: number; low: Segment; high: Segment }[] = []
  const rings = [edges(boundary), ...patches.map(edges)]
  type Span = { low: Segment; high: Segment; lo: number; hi: number }
  const intervals = (segments: Segment[], x: number): Span[] => {
    const hits = segments
      .filter(([a, b]) => x > Math.min(a[0], b[0]) && x < Math.max(a[0], b[0]))
      .map((line) => ({ line, z: at(line, x) }))
      .sort((a, b) => a.z - b.z)
    const spans: Span[] = []
    for (let i = 1; i < hits.length; i += 2) {
      const low = hits[i - 1]!,
        high = hits[i]!
      if (high.z - low.z > EPS)
        spans.push({ low: low.line, high: high.line, lo: low.z, hi: high.z })
    }
    return spans
  }
  for (let i = 1; i < xs.length; i++) {
    const left = xs[i - 1]!,
      right = xs[i]!,
      mid = (left + right) / 2
    const spans = rings
      .slice(1)
      .flatMap((ring) => intervals(ring, mid))
      .sort((a, b) => a.lo - b.lo)
    const union: Span[] = []
    for (const span of spans) {
      const last = union.at(-1)
      if (!last || span.lo > last.hi + EPS) union.push({ ...span })
      else if (span.hi > last.hi) {
        last.high = span.high
        last.hi = span.hi
      }
    }
    const holes = intervals(rings[0]!, mid)
    for (const span of union) {
      let low: Segment | null = span.low,
        lo = span.lo
      for (const hole of holes) {
        if (hole.hi <= lo + EPS) continue
        if (hole.lo >= span.hi - EPS) break
        if (hole.lo > lo + EPS) cells.push({ left, right, low, high: hole.low })
        if (hole.hi >= span.hi - EPS) {
          low = null
          break
        }
        low = hole.high
        lo = hole.hi
      }
      if (low) cells.push({ left, right, low, high: span.high })
    }
  }
  // Split both sides of every band at the same heights, avoiding T-junctions and internal walls.
  const zs = new Map<number, number[]>()
  for (const c of cells)
    for (const x of [c.left, c.right])
      zs.set(x, [...(zs.get(x) ?? []), at(c.low, x), at(c.high, x)])
  for (const [x, z] of zs) zs.set(x, unique(z))
  const triangles: [Point, Point, Point][] = []
  const perimeter = new Map<string, Segment>()
  for (const c of cells) {
    const side = (x: number) =>
      zs
        .get(x)!
        .filter((z) => z >= at(c.low, x) - EPS && z <= at(c.high, x) + EPS)
        .map((z): Point => [x, z])
    const points = [...side(c.left), ...side(c.right).reverse()].filter(
      (p, i, a) => pointKey(p) !== pointKey(a[(i + a.length - 1) % a.length]!),
    )
    const centre: Point = [
      (c.left + c.right) / 2,
      (at(c.low, (c.left + c.right) / 2) + at(c.high, (c.left + c.right) / 2)) / 2,
    ]
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!,
        b = points[(i + 1) % points.length]!
      if (Math.abs(cross(centre, a, b)) > EPS) triangles.push([centre, a, b])
      const key = [pointKey(a), pointKey(b)].sort().join('|')
      if (perimeter.has(key)) perimeter.delete(key)
      else perimeter.set(key, [a, b])
    }
  }
  // Trace only union boundaries, remove straight sweep seams, and triangulate the compact
  // rings. Retain the closed cell mesh fallback for exact point-contact branching.
  const starts = new Map<string, Segment>()
  let simple = true
  for (const segment of perimeter.values()) {
    const key = pointKey(segment[0])
    if (starts.has(key)) {
      simple = false
      break
    }
    starts.set(key, segment)
  }
  if (simple) {
    const loops: Point[][] = []
    while (starts.size) {
      const first = starts.values().next().value!
      const loop: Point[] = []
      let edge: Segment | undefined = first
      while (edge) {
        loop.push(edge[0])
        starts.delete(pointKey(edge[0]))
        if (pointKey(edge[1]) === pointKey(first[0])) break
        edge = starts.get(pointKey(edge[1]))
      }
      if (!edge) {
        simple = false
        break
      }
      let changed = true
      while (changed && loop.length > 3) {
        changed = false
        for (let i = 0; i < loop.length; i++) {
          const prev = loop[(i + loop.length - 1) % loop.length]!,
            p = loop[i]!,
            next = loop[(i + 1) % loop.length]!
          if (
            Math.abs(cross(prev, p, next)) <= EPS &&
            (p[0] - prev[0]) * (next[0] - p[0]) + (p[1] - prev[1]) * (next[1] - p[1]) >= 0
          ) {
            loop.splice(i, 1)
            changed = true
            break
          }
        }
      }
      if (Math.abs(signedArea(loop)) > EPS) loops.push(loop)
    }
    const outer = loops.filter((loop) => signedArea(loop) < 0),
      holes = loops.filter((loop) => signedArea(loop) > 0)
    if (simple && outer.length === 1) return prism(outer[0]!, bottom, height, holes)
  }
  const positions: number[] = []
  const face = (a: readonly number[], b: readonly number[], c: readonly number[]) =>
    positions.push(...a, ...b, ...c)
  const vertex = ([x, z]: Point, y: number) => [x, y, z]
  for (const triangle of triangles) {
    const a = triangle[0]
    let [, b, c] = triangle
    // Negative plan winding faces up in scene coordinates.
    if (cross(a, b, c) > 0) [b, c] = [c, b]
    face(vertex(a, bottom + height), vertex(b, bottom + height), vertex(c, bottom + height))
    face(vertex(a, bottom), vertex(c, bottom), vertex(b, bottom))
  }
  for (const [a, b] of perimeter.values()) {
    // Cells run clockwise in scene top view; their outside is to the left in plan coordinates.
    face(vertex(a, bottom), vertex(b, bottom), vertex(b, bottom + height))
    face(vertex(a, bottom), vertex(b, bottom + height), vertex(a, bottom + height))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  const uv = positions.flatMap((v, i) => (i % 3 === 0 ? [v, -positions[i + 2]!] : []))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geometry
}
