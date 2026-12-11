import {
  distance,
  exteriorFacadeSpan,
  facadePlanSpans,
  facadeWallSpace,
  locatePoint,
  polygonArea,
  signedArea,
  unionPlanRegions,
  wallContours,
  wallSegments,
  WALL_THICKNESS_M,
} from '@store/shared'
import type { Point, ShopType, Space } from '@store/shared'

type Rim = { a: Point; b: Point; outerA: Point; outerB: Point }
const normal = (at: Point, outer: Point): Point => {
  const width = distance(at, outer)
  return [(outer[0] - at[0]) / width, (outer[1] - at[1]) / width]
}

/** Continue the two exterior cladding planes to their shared corner. */
function joinCorner(at: Point, outerA: Point, outerB: Point, boundary: Point[]): Point[] {
  const a = normal(at, outerA)
  const b = normal(at, outerB)
  const depthA = distance(at, outerA)
  const depthB = distance(at, outerB)
  const dot = a[0] * b[0] + a[1] * b[1]
  const det = 1 - dot ** 2
  if (det < 1e-9) return []
  const s = (depthA - dot * depthB) / det
  const t = (depthB - dot * depthA) / det
  const join: Point = [at[0] + s * a[0] + t * b[0], at[1] + s * a[1] + t * b[1]]
  const tip: Point = [(at[0] + outerA[0] + outerB[0]) / 3, (at[1] + outerA[1] + outerB[1]) / 3]
  if (locatePoint(tip, boundary) !== 'outside') return []
  return distance(at, join) <= 4 * Math.max(depthA, depthB)
    ? [at, outerA, join, outerB]
    : [at, outerA, outerB]
}

function cornerFills(frontage: Rim[], walls: Rim[], boundary: Point[]) {
  const corners: Point[][] = []
  const ends = (rim: Rim) =>
    [
      [rim.a, rim.outerA],
      [rim.b, rim.outerB],
    ] as const
  for (const [i, rim] of frontage.entries()) {
    for (const other of [...walls, ...frontage.slice(i + 1)]) {
      for (const [at, outer] of ends(rim)) {
        const match = ends(other).find(([end]) => distance(at, end) <= 1e-6)
        if (!match) continue
        const wedge = joinCorner(at, outer, match[1], boundary)
        if (wedge.length && polygonArea(wedge) > 1e-6) corners.push(wedge)
      }
    }
  }
  return corners
}

export function ceilingCap(space: Space, shop: ShopType, facadeVisible: boolean) {
  const wallSpace = facadeVisible ? facadeWallSpace(space, shop) : space
  const wall = wallContours(wallSpace, shop)
  const facade = facadeVisible && shop === 'side_hall' ? facadePlanSpans(space, shop) : []
  const rims: Rim[] = facade.flatMap((span) => {
    const outer = exteriorFacadeSpan(space, span)
    return distance(span.a, outer.a) > 1e-6
      ? [{ a: span.a, b: span.b, outerA: outer.a, outerB: outer.b }]
      : []
  })
  const walls = wallSegments(wallSpace, shop).map(({ a, b, outward: [x, z] }): Rim => ({
    a,
    b,
    outerA: [a[0] + x * WALL_THICKNESS_M, a[1] + z * WALL_THICKNESS_M],
    outerB: [b[0] + x * WALL_THICKNESS_M, b[1] + z * WALL_THICKNESS_M],
  }))
  const additions = [
    ...wall,
    ...rims.map(({ a, b, outerA, outerB }) => [a, b, outerB, outerA]),
    ...cornerFills(rims, walls, space.boundary),
  ]
  const group = (outlines: Point[][]) => {
    const holes = outlines.filter((ring) => signedArea(ring) < 0)
    return outlines
      .filter((ring) => signedArea(ring) > 0)
      .map((polygon) => ({
        polygon,
        holes: holes.filter((hole) => locatePoint(hole[0]!, polygon) === 'inside'),
      }))
  }
  return {
    cover: group(unionPlanRegions([space.boundary, ...additions])),
    rim: group(unionPlanRegions(additions, space.boundary)),
  }
}
