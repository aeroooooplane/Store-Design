import {
  facadePoint,
  facadeWallSpace,
  reviewFacadeConfig,
  supportsFacade,
} from '../facade/forms.ts'
import { fixtureOutline } from '../fixtures/outline.ts'
import { edges, locatePoint, segmentsIntersect } from '../geometry/index.ts'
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
  const solids: { ring: Polygon; bottom: number; top: number; sides: [Point, Point][] }[] = []
  function add(ring: Polygon, top: number, bottom = 0) {
    if (top > bottom) solids.push({ ring, top, bottom, sides: edges(ring) })
  }
  // The renderer extrudes every run up to the ceiling, including legacy cutaways.
  for (const wall of wallBands(facadeWallSpace(space, shop), shop)) add(wall.polygon, space.height)
  for (const o of space.obstacles) add(o.polygon, o.height ?? space.height)
  for (const f of layout?.fixtures ?? []) add(fixtureOutline(f), f.h)
  for (const item of layout?.items ?? []) {
    const bottom = item.mount && item.mount !== 'floor' ? (item.elevation ?? 0) : 0
    add(itemCorners(item), bottom + item.h, bottom)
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
  function clear(eye: Vec3, target: Vec3) {
    const dy = target[1] - eye[1]
    const at = (t: number): Point => [
      eye[0] + t * (target[0] - eye[0]),
      eye[2] + t * (target[2] - eye[2]),
    ]
    return !solids.some(({ ring, bottom, top, sides }) => {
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
  return { clear, openings }
}
