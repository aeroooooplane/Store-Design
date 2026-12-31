import {
  nearestQuarter,
  placedBox,
  polygonOverlapsObb,
  segmentIntersectsObbInterior,
  turnPoint,
} from '../geometry/obb.ts'
import { locatePoint, polygonInsidePolygon } from '../geometry/polygon.ts'
import type { Point } from '../geometry/types.ts'
import { facingAfter } from '../planner/orientation.ts'
import type { FrontAxis } from '../schemas/asset.ts'
import type { Fixture, LayoutItem } from '../schemas/layout.ts'
import { EPSILON_M, roundM } from '../units.ts'
import { fixtureOutline, fixtureOutlineFaces } from './outline.ts'
import type { FixtureOutlineEdit, FixtureOutlineFace } from './outline.ts'

const CONTACT_M = 0.012

type Raised = 'wall' | 'embedded'
type Item = Pick<LayoutItem, 'cx' | 'cz' | 'w' | 'd' | 'h' | 'rotation' | 'mount' | 'elevation'>

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]

function at(face: FixtureOutlineFace, distance: number, offset = 0): Point {
  return [
    face.a[0] + face.tangent[0] * distance + face.outward[0] * offset,
    face.a[1] + face.tangent[1] * distance + face.outward[1] * offset,
  ]
}

function footprint(item: Item, rotation: number) {
  return (nearestQuarter(item.rotation) - nearestQuarter(rotation)) % 180 === 0
    ? { w: item.w, d: item.d }
    : { w: item.d, d: item.w }
}

function turn(from: Point, to: Point) {
  return (Math.atan2(from[0] * to[1] - from[1] * to[0], dot(from, to)) * 180) / Math.PI
}

function directionAngle(degrees: number) {
  return (Math.round((degrees + 720) * 1000) / 1000) % 360
}

function profile(item: Pick<LayoutItem, 'w' | 'd' | 'rotation'>, face: FixtureOutlineFace) {
  const tilt = item.rotation - nearestQuarter(item.rotation)
  const axis = turnPoint(1, 0, tilt)
  const crossAxis: Point = [-axis[1], axis[0]]
  const alongX = Math.abs(dot(axis, face.tangent))
  const alongZ = Math.abs(dot(crossAxis, face.tangent))
  if (Math.max(alongX, alongZ) < 0.9999) return null
  return alongX > alongZ ? { width: item.w, depth: item.d } : { width: item.d, depth: item.w }
}

/** Consecutive collinear nodes remain one continuous support after an insertion. */
function run(face: FixtureOutlineFace, faces: readonly FixtureOutlineFace[]) {
  const index = faces.indexOf(face)
  let low = 0
  let high = face.length
  for (const direction of [-1, 1] as const) {
    for (let step = 1; step < faces.length; step++) {
      const other = faces[(index + faces.length + step * direction) % faces.length]!
      if (
        dot(face.outward, other.outward) < 1 - 1e-8 ||
        Math.abs(dot(minus(other.a, face.a), face.outward)) > EPSILON_M
      )
        break
      low = Math.min(low, dot(minus(other.a, face.a), face.tangent))
      high = Math.max(high, dot(minus(other.b, face.a), face.tangent))
    }
  }
  return { low, high }
}

function cabinetCut(
  face: FixtureOutlineFace,
  centre: number,
  half: number,
  bottom: number,
  items: readonly LayoutItem[],
) {
  const a = at(face, centre - half + EPSILON_M, -EPSILON_M * 2)
  const b = at(face, centre + half - EPSILON_M, -EPSILON_M * 2)
  return items.some(
    (item) =>
      (!item.mount || item.mount === 'floor') &&
      (item.function === 'accessory_cabinet' || item.function === 'side_cabinet') &&
      bottom < item.h - EPSILON_M &&
      segmentIntersectsObbInterior(a, b, placedBox(item)),
  )
}

function canInset(
  fixture: Fixture,
  face: FixtureOutlineFace,
  centre: number,
  width: number,
  depth: number,
) {
  const half = width / 2
  const footprint = [
    at(face, centre - half),
    at(face, centre + half),
    at(face, centre + half, -depth),
    at(face, centre - half, -depth),
  ]
  return polygonInsidePolygon(footprint, fixtureOutline(fixture))
}

interface Contact {
  face: FixtureOutlineFace
  along: number
  width: number
  depth: number
}

function fixtureContact(
  item: Item,
  fixture: Fixture,
  items: readonly LayoutItem[],
): Contact | null {
  const mount = item.mount
  if (mount !== 'wall' && mount !== 'embedded') return null
  const bottom = item.elevation ?? 0
  if (bottom < -EPSILON_M || bottom + item.h > fixture.h + EPSILON_M) return null
  const centre: Point = [item.cx, item.cz]
  const faces = fixtureOutlineFaces(fixtureOutline(fixture))
  for (const face of faces) {
    const size = profile(item, face)
    if (!size) continue
    const vector = minus(centre, face.a)
    const along = dot(vector, face.tangent)
    const offset = (mount === 'wall' ? size.depth : -size.depth) / 2
    if (Math.abs(dot(vector, face.outward) - offset) > CONTACT_M) continue
    if (along < -EPSILON_M || along > face.length + EPSILON_M) continue
    const half = size.width / 2
    const { low, high } = run(face, faces)
    if (along - half < low - CONTACT_M || along + half > high + CONTACT_M) continue
    if (cabinetCut(face, along, half, bottom, items)) continue
    if (mount === 'embedded' && !canInset(fixture, face, along, size.width, size.depth)) continue
    return { face, along, ...size }
  }
  return null
}

/** Geometric contact also recognizes older pieces whose data has no explicit wall attachment. */
export function mountedFixture(
  item: Item,
  fixtures: readonly Fixture[],
  items: readonly LayoutItem[] = [],
) {
  return fixtures.find((fixture) => fixture.outline && fixtureContact(item, fixture, items))
}

export interface FixtureSnapRequest {
  point: Point
  front: FrontAxis | null
  reach: number
  normal?: Point | undefined
  surface?: boolean | undefined
  targetId?: string | undefined
  adding?: boolean | undefined
  allowInset?: boolean | undefined
}

export type FixtureMountPlacement = Pick<LayoutItem, 'cx' | 'cz' | 'w' | 'd' | 'rotation'> & {
  mount: Raised
  elevation: number
}

export function snapToFixtureOutline(
  item: Item,
  fixtures: readonly Fixture[],
  items: readonly LayoutItem[],
  request: FixtureSnapRequest,
): FixtureMountPlacement | null {
  const { point, front, reach, normal, surface, targetId, adding, allowInset } = request
  const native = facingAfter(front && front !== 'any' ? front : '+Z', 0)
  let best: { gap: number; placement: FixtureMountPlacement } | null = null
  for (const fixture of fixtures) {
    if (!fixture.outline || (targetId && fixture.id !== targetId) || item.h > fixture.h) continue
    const polygon = fixtureOutline(fixture)
    const contact = !adding && fixtureContact(item, fixture, items)
    const inside = surface && !normal && locatePoint(point, polygon) === 'inside'
    const faces = fixtureOutlineFaces(polygon)
    for (const face of faces) {
      if (normal && dot(face.outward, normal) < 0.95) continue
      const vector = minus(point, face.a)
      const along = dot(vector, face.tangent)
      if (along < -EPSILON_M || along > face.length + EPSILON_M) continue
      const rotation = directionAngle(turn(native, face.outward))
      const size = footprint(item, rotation)
      const shape = profile({ ...item, ...size, rotation }, face)
      if (!shape) continue
      const half = shape.width / 2
      const { low, high } = run(face, faces)
      if (high - low < shape.width - EPSILON_M) continue
      const centre = Math.max(low + half, Math.min(high - half, along))
      const across = dot(vector, face.outward)
      const canEmbed =
        (item.mount === 'embedded' || (allowInset && (adding || across < 0))) &&
        canInset(fixture, face, centre, shape.width, shape.depth)
      const mount = canEmbed ? 'embedded' : 'wall'
      if (item.mount === 'embedded' && !allowInset && !canEmbed) continue
      const offset = ((canEmbed ? -1 : 1) * shape.depth) / 2
      const gap = surface || normal ? Math.abs(across) : Math.hypot(centre - along, across - offset)
      if (
        (!inside && gap > reach + (surface || normal ? 0 : shape.depth / 2)) ||
        (best && best.gap <= gap)
      )
        continue
      const defaultBottom =
        fixture.h < 1.6 ? (fixture.h - item.h) / 2 : Math.min(2.4, fixture.h) - item.h
      const elevation = roundM(
        Math.max(0, contact && item.elevation !== undefined ? item.elevation : defaultBottom),
      )
      if (cabinetCut(face, centre, half, elevation, items)) continue
      const [probeX, probeZ] = at(face, centre, CONTACT_M)
      if (
        fixtures.some(
          (other) =>
            other.id !== fixture.id &&
            other.h > elevation + EPSILON_M &&
            locatePoint([probeX, probeZ], fixtureOutline(other)) === 'inside',
        )
      )
        continue
      const [cx, cz] = at(face, centre, offset)
      best = {
        gap,
        placement: { cx: roundM(cx), cz: roundM(cz), ...size, rotation, mount, elevation },
      }
    }
  }
  return best?.placement ?? null
}

/** Moves supported items with the modified edge in the same layout undo step as the wall. */
export function followFixtureOutline(
  items: readonly LayoutItem[],
  before: Fixture,
  after: Fixture,
  edit?: FixtureOutlineEdit,
): LayoutItem[] {
  const oldFaces = fixtureOutlineFaces(fixtureOutline(before))
  const newFaces = fixtureOutlineFaces(fixtureOutline(after))
  return items.map((item) => {
    if (item.locked) return item
    const contact = fixtureContact(item, before, items)
    if (!contact) return item
    const { face } = contact
    let index = face.index
    let ratio = contact.along / face.length
    let join = false
    if (edit?.type === 'rectangle') {
      // An arbitrary polygon may have several segments on the same side of its local box.
      const best = newFaces.reduce((a, b) =>
        dot(a.outward, face.outward) >= dot(b.outward, face.outward) ? a : b,
      )
      index = best.index
      join = true
    } else if (edit?.type === 'insert') {
      if (index > edit.edge) index++
      else if (index === edit.edge) {
        if (ratio > 0.5) {
          index++
          ratio = (ratio - 0.5) * 2
        } else ratio *= 2
      }
    } else if (edit?.type === 'remove') {
      const previous = (edit.vertex + oldFaces.length - 1) % oldFaces.length
      join = index === previous || index === edit.vertex
      if (join) index = edit.vertex === 0 ? newFaces.length - 1 : edit.vertex - 1
      else if (index > edit.vertex) index--
    }
    const next = newFaces[index]
    if (!next || item.h > after.h) return item
    const projected = join
      ? dot(minus(at(face, contact.along), next.a), next.tangent)
      : ratio * next.length
    const { low, high } = run(next, newFaces)
    const half = contact.width / 2
    if (high - low < contact.width - EPSILON_M) return item
    const along = Math.max(low + half, Math.min(high - half, projected))
    const elevation = roundM(Math.max(0, Math.min(item.elevation ?? 0, after.h - item.h)))
    if (cabinetCut(next, along, half, elevation, items)) return item
    const inset = item.mount === 'embedded'
    if (inset && !canInset(after, next, along, contact.width, contact.depth)) return item
    const rotation = directionAngle(item.rotation + turn(face.outward, next.outward))
    const [cx, cz] = at(next, along, ((inset ? -1 : 1) * contact.depth) / 2)
    return {
      ...item,
      ...footprint(item, rotation),
      rotation,
      cx: roundM(cx),
      cz: roundM(cz),
      elevation,
    }
  })
}

/** Flush snapping for props already aligned with the actual edge of a polygon. */
export function fixtureFlushSnap(
  item: Pick<LayoutItem, 'w' | 'd' | 'rotation'>,
  point: Point,
  fixtures: readonly Fixture[],
  reach: number,
): { cx: number; cz: number } | null {
  let best: { gap: number; cx: number; cz: number } | null = null
  for (const fixture of fixtures) {
    const polygon = fixtureOutline(fixture)
    for (const face of fixtureOutlineFaces(polygon)) {
      const size = profile(item, face)
      if (!size) continue
      const from = minus(point, face.a)
      const along = dot(from, face.tangent)
      if (along + size.width / 2 <= 0 || along - size.width / 2 >= face.length) continue
      const cross = dot(from, face.outward)
      if (cross < -EPSILON_M) continue
      // A drawn edge can differ slightly from a quarter turn. Use the nearest
      // corner of the rotated footprint so even long cabinets stay outside.
      const axis = turnPoint(1, 0, item.rotation - nearestQuarter(item.rotation))
      const offset =
        (Math.abs(dot(axis, face.outward)) * item.w + Math.abs(dot(axis, face.tangent)) * item.d) /
        2
      const gap = Math.abs(cross - offset)
      if (gap > reach || (best && best.gap <= gap)) continue
      const [cx, cz] = at(face, along, offset)
      const candidate = { ...item, cx: roundM(cx), cz: roundM(cz) }
      if (!polygonOverlapsObb(polygon, placedBox(candidate)))
        best = { gap, cx: roundM(cx), cz: roundM(cz) }
    }
  }
  return best && { cx: best.cx, cz: best.cz }
}
