import { obbCorners, turnPoint } from '../geometry/obb.ts'
import {
  closestPointOnSegment,
  cross,
  distance,
  edges,
  isSimplePolygon,
  polygonArea,
  signedArea,
} from '../geometry/polygon.ts'
import type { Point, Polygon } from '../geometry/types.ts'
import type { Fixture } from '../schemas/layout.ts'
import { EPSILON_M, roundM } from '../units.ts'

export const MAX_FIXTURE_VERTICES = 64

type Footprint = Pick<Fixture, 'cx' | 'cz' | 'w' | 'd' | 'rotation' | 'outline'>

export type FixtureOutlineEdit =
  | { type: 'rectangle' }
  | { type: 'edge'; edge: number; a: Point; b: Point }
  | { type: 'insert'; edge: number }
  | { type: 'move'; vertex: number; point: Point }
  | { type: 'remove'; vertex: number }

/** Converts stored local fractions to the actual closed outline in plan metres. */
export function fixtureOutline(fixture: Footprint): Point[] {
  const angle = fixture.rotation ?? 0
  if (!fixture.outline) return obbCorners({ ...fixture, angle })
  return fixture.outline.map(([x, z]) => {
    const [dx, dz] = turnPoint(x * fixture.w, z * fixture.d, angle)
    return [fixture.cx + dx, fixture.cz + dz]
  })
}

export function fixtureOutlineProblem(points: Polygon): string | undefined {
  if (points.length < 3) return '墙面基层至少保留 3 个节点。'
  if (points.length > MAX_FIXTURE_VERTICES) return '墙面基层最多支持 64 个节点。'
  if (points.some(([x, z]) => !Number.isFinite(x) || !Number.isFinite(z))) {
    return '请输入有效的节点坐标。'
  }
  if (edges(points).some(([a, b]) => distance(a, b) < 0.01 - EPSILON_M)) {
    return '相邻节点至少要相距 10 mm。'
  }
  if (!isSimplePolygon(points)) return '轮廓不能交叉、折回或退化成直线。'
  if (polygonArea(points) < 0.0025) return '墙面基层的轮廓面积太小。'
  return undefined
}

type OutlineResult = { fixture: Fixture; selected: number } | { error: string }

/** Keeps the existing fixture's angle, finish and height when changing its shape. */
export function editFixtureOutline(fixture: Fixture, edit: FixtureOutlineEdit): OutlineResult {
  if (edit.type === 'rectangle') {
    const rect = { ...fixture }
    delete rect.outline
    return { fixture: rect, selected: 0 }
  }
  const original = fixtureOutline(fixture)
  const index = 'edge' in edit ? edit.edge : edit.vertex
  if (!Number.isInteger(index) || index < 0 || index >= original.length) {
    return { error: '请先选中要编辑的边或节点。' }
  }

  const points = [...original]
  let selected = index
  if (edit.type === 'insert') {
    const a = original[index]!
    const b = original[(index + 1) % original.length]!
    points.splice(index + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
    selected = index + 1
  } else if (edit.type === 'edge') {
    points[index] = edit.a
    points[(index + 1) % points.length] = edit.b
  } else if (edit.type === 'move') {
    points[index] = [roundM(edit.point[0]), roundM(edit.point[1])]
  } else {
    points.splice(index, 1)
    selected = Math.min(index, points.length - 1)
  }

  const invalid = fixtureOutlineProblem(points)
  if (invalid) return { error: invalid }
  if (signedArea(original) * signedArea(points) < 0) {
    return { error: '节点不能越过对边导致轮廓翻转。' }
  }

  const angle = fixture.rotation ?? 0
  const local = points.map(([x, z]) => turnPoint(x - fixture.cx, z - fixture.cz, -angle))
  const xs = local.map(([x]) => x)
  const zs = local.map(([, z]) => z)
  const minX = Math.min(...xs)
  const minZ = Math.min(...zs)
  const maxX = Math.max(...xs)
  const maxZ = Math.max(...zs)
  const w = maxX - minX
  const d = maxZ - minZ
  if (w > 50 || d > 50) return { error: '墙面基层的长度和宽度不能超过 50 m。' }

  const mx = (minX + maxX) / 2
  const mz = (minZ + maxZ) / 2
  const [dx, dz] = turnPoint(mx, mz, angle)
  const fraction = (value: number) => Math.max(-0.5, Math.min(0.5, Math.round(value * 1e8) / 1e8))
  return {
    selected,
    fixture: {
      ...fixture,
      cx: fixture.cx + dx,
      cz: fixture.cz + dz,
      w,
      d,
      outline: local.map(([x, z]) => [fraction((x - mx) / w), fraction((z - mz) / d)]),
    },
  }
}

export interface FixtureOutlineFace {
  index: number
  a: Point
  b: Point
  length: number
  tangent: Point
  outward: Point
}

/** Real sides, including diagonal edges and concave returns, with normals facing away from the solid. */
export function fixtureOutlineFaces(points: Polygon): FixtureOutlineFace[] {
  const sign = signedArea(points) >= 0 ? 1 : -1
  return edges(points).flatMap(([a, b], index) => {
    const length = distance(a, b)
    if (length <= EPSILON_M) return []
    const tangent = [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as const
    return [{ index, a, b, length, tangent, outward: [sign * tangent[1], -sign * tangent[0]] }]
  })
}

/** Convex cells for cutting cabinet niches out of a valid concave outline. */
export function fixtureOutlineTriangles(points: Polygon): Point[][] {
  const sameDirection = signedArea(points) >= 0 ? points : [...points].reverse()
  const vertices = sameDirection.filter((p, i) => {
    const before = sameDirection[(i + sameDirection.length - 1) % sameDirection.length]!
    const after = sameDirection[(i + 1) % sameDirection.length]!
    return Math.abs(cross(before, p, after)) > 1e-9
  })
  const triangles: Point[][] = []
  while (vertices.length > 3) {
    const ear = vertices.findIndex((p, i) => {
      const before = vertices[(i + vertices.length - 1) % vertices.length]!
      const after = vertices[(i + 1) % vertices.length]!
      if (cross(before, p, after) <= 1e-9) return false
      return !vertices.some(
        (other) =>
          other !== before &&
          other !== p &&
          other !== after &&
          cross(before, p, other) >= -1e-9 &&
          cross(p, after, other) >= -1e-9 &&
          cross(after, before, other) >= -1e-9,
      )
    })
    if (ear === -1) return []
    triangles.push([
      vertices[(ear + vertices.length - 1) % vertices.length]!,
      vertices[ear]!,
      vertices[(ear + 1) % vertices.length]!,
    ])
    vertices.splice(ear, 1)
  }
  if (vertices.length === 3) triangles.push(vertices)
  return triangles
}

/** Prefer a nearby corner; otherwise use the nearest point on a real finite edge. */
export function snapFixtureVertex(
  point: Point,
  targets: readonly { a: Point; b: Point }[],
  reach = 0.1,
): Point {
  let bestCorner: Point | undefined
  let cornerGap = reach + EPSILON_M
  let bestEdge = point
  let edgeGap = cornerGap
  for (const { a, b } of targets) {
    for (const endpoint of [a, b]) {
      const gap = distance(point, endpoint)
      if (gap >= cornerGap) continue
      bestCorner = endpoint
      cornerGap = gap
    }
    const nearest = closestPointOnSegment(point, a, b)
    const gap = distance(point, nearest)
    if (gap >= edgeGap) continue
    bestEdge = nearest
    edgeGap = gap
  }
  return bestCorner ?? bestEdge
}
