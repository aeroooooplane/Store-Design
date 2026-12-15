import {
  facadePoint,
  facadeWallSpace,
  reviewFacadeConfig,
  supportsFacade,
} from '../facade/forms.ts'
import { fixtureOutline, fixtureOutlineFaces } from '../fixtures/outline.ts'
import { distance, edges, isClockwise, locatePoint, segmentsIntersect } from '../geometry/index.ts'
import type { Point, Polygon } from '../geometry/index.ts'
import type { ShopType } from '../enums.ts'
import { facadeKind } from '../schemas/facade.ts'
import { itemCorners } from '../schemas/layout.ts'
import type { Layout } from '../schemas/layout.ts'
import type { Space } from '../schemas/space.ts'
import { wallBands } from './wall-bands.ts'

export type Vec3 = [number, number, number]
export const shift = (p: Point, v: Point, t: number): Point => [p[0] + v[0] * t, p[1] + v[1] * t]
export const plan = (v: Vec3): Point => [v[0], v[2]]

/** Clip sight lines to each solid's height before testing its polygon, including end caps. */
export function cameraScene(space: Space, shop: ShopType, layout?: Layout | null) {
  const openings: Space['openEdges'] = []
  const faces: {
    a: Point
    b: Point
    surface: Polygon
    normal: Point
    height: number
    kind: '墙面' | '隔板' | '陈列'
  }[] = []
  function display(ring: Polygon, height: number, kind: '隔板' | '陈列') {
    for (const face of fixtureOutlineFaces(ring)) {
      if (face.length >= 0.55)
        faces.push({ surface: ring, a: face.a, b: face.b, normal: face.outward, height, kind })
    }
  }
  const solids: {
    ring: Polygon
    bottom: number
    top: number
    sides: [Point, Point][]
    minX: number
    minZ: number
    maxX: number
    maxZ: number
  }[] = []
  function add(ring: Polygon, top: number, bottom = 0) {
    if (top <= bottom) return
    const xs = ring.map((p) => p[0]),
      zs = ring.map((p) => p[1])
    solids.push({
      ring,
      top,
      bottom,
      sides: edges(ring),
      minX: Math.min(...xs) - 0.001,
      maxX: Math.max(...xs) + 0.001,
      minZ: Math.min(...zs) - 0.001,
      maxZ: Math.max(...zs) + 0.001,
    })
  }
  // The renderer extrudes every run up to the ceiling, including legacy cutaways.
  const sign = isClockwise(space.boundary) ? 1 : -1
  for (const wall of wallBands(facadeWallSpace(space, shop), shop)) {
    add(wall.polygon, space.height)
    const [a, b] = wall.polygon
    if (!a || !b) continue
    // Wall bands start with the original inner run in boundary order.
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz)
    if (!length) continue
    faces.push({
      a,
      b,
      surface: wall.polygon,
      normal: [(-dz * sign) / length, (dx * sign) / length],
      height: space.height,
      kind: '墙面',
    })
  }
  // A vertex on a straight wall does not end the elevation. Only join runs
  // sharing an endpoint and the same normal, including across the ring seam.
  for (let i = faces.length - 1; i >= 0 && faces.length > 1; i--) {
    const current = faces[i]!
    const next = faces[(i + 1) % faces.length]!
    if (distance(current.b, next.a) < 1e-6 && distance(current.normal, next.normal) < 1e-6) {
      next.a = current.a
      faces.splice(i, 1)
    }
  }
  for (const o of space.obstacles) add(o.polygon, o.height ?? space.height)
  for (const f of layout?.fixtures ?? []) {
    const outline = fixtureOutline(f)
    add(outline, f.h)
    if (f.h >= 1.1) display(outline, f.h, '隔板')
  }
  for (const item of layout?.items ?? []) {
    const bottom = item.mount && item.mount !== 'floor' ? (item.elevation ?? 0) : 0
    const corners = itemCorners(item)
    add(corners, bottom + item.h, bottom)
    if (!bottom && item.h >= 0.55) display(corners, item.h, '陈列')
  }
  const config = space.facade
  // SI and market change the artwork, not the opening dimensions.
  if (config && supportsFacade(shop, facadeKind(config))) {
    const sections = reviewFacadeConfig(space, config, 'SI1.0', 'domestic')?.sections ?? []
    for (const s of sections) {
      const at = (x: number) => facadePoint(s.frame, x)
      function panel(start: number, end: number, bottom: number, top: number) {
        if (end <= start) return
        const a = at(start),
          b = at(end),
          d = s.inwardFacing ? -s.thickness : s.thickness
        add([a, b, shift(b, s.frame.outward, d), shift(a, s.frame.outward, d)], top, bottom)
      }
      panel(0, s.frame.width, s.fasciaBottom, s.fasciaBottom + s.fasciaHeight)
      if (s.posts) {
        panel(0, s.posts, 0, s.fasciaBottom)
        panel(s.frame.width - s.posts, s.frame.width, 0, s.fasciaBottom)
      }
      if (s.beamOnly) continue
      let cursor = 0
      for (const o of s.openings) {
        panel(cursor, o.start, 0, s.fasciaBottom)
        panel(o.start, o.end, o.height, s.fasciaBottom)
        openings.push({ a: [...at(o.start)], b: [...at(o.end)] })
        cursor = o.end
      }
      panel(cursor, s.frame.width, 0, s.fasciaBottom)
    }
  }
  function clear(eye: Vec3, target: Vec3, contents?: ReadonlySet<Polygon>) {
    const dy = target[1] - eye[1]
    const at = (t: number): Point => [
      eye[0] + t * (target[0] - eye[0]),
      eye[2] + t * (target[2] - eye[2]),
    ]
    const x0 = Math.min(eye[0], target[0]),
      x1 = Math.max(eye[0], target[0]),
      z0 = Math.min(eye[2], target[2]),
      z1 = Math.max(eye[2], target[2])
    return !solids.some(({ ring, bottom, top, sides, minX, minZ, maxX, maxZ }) => {
      if (contents?.has(ring)) return false
      if (x1 < minX || x0 > maxX || z1 < minZ || z0 > maxZ) return false
      if (Math.min(eye[1], target[1]) > top || Math.max(eye[1], target[1]) < bottom) return false
      const t0 = dy ? (bottom - eye[1]) / dy : 0,
        t1 = dy ? (top - eye[1]) / dy : 1
      const a = at(Math.max(0, Math.min(t0, t1))),
        b = at(Math.min(1, Math.max(t0, t1)))
      return (
        locatePoint(a, ring) !== 'outside' || sides.some(([p, q]) => segmentsIntersect(a, b, p, q))
      )
    })
  }
  return { clear, openings, faces }
}
