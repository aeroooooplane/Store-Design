import {
  fixtureStraightRect,
  fixtureOutline,
  fixtureOutlineFaces,
  fixtureFlushSnap,
  itemTilt,
  roundM,
  boundaryFlushSnap,
  wallFlushSnap,
  wallLines,
} from '@store/shared'
import type { Fixture, LayoutItem, Space } from '@store/shared'

/** Dragged props stick to walls and neighbours within this distance (metres). */
export const SNAP_DISTANCE_M = 0.1
/** Props further apart than this across the snapping axis are not neighbours. */
const NEIGHBOUR_M = 1.5
const EPS = 1e-6

interface Line {
  /** Coordinate of the line on the snapping axis. */
  at: number
  /** Extent along the other axis, used to decide whether the line is next to the prop. */
  from: number
  to: number
  /** Which prop edges may meet this line: low = left/top edge, high = right/bottom edge. */
  edges: ('low' | 'high')[]
}

function overlaps(a0: number, a1: number, b0: number, b1: number, margin: number) {
  return a0 < b1 + margin && b0 < a1 + margin
}

/** Best shift (≤ SNAP_DISTANCE_M) that brings one of the prop's edges onto a line. */
function bestShift(low: number, high: number, cross0: number, cross1: number, lines: Line[]) {
  let best: number | null = null
  for (const line of lines) {
    if (!overlaps(cross0, cross1, line.from, line.to, SNAP_DISTANCE_M)) continue
    for (const side of line.edges) {
      const shift = line.at - (side === 'low' ? low : high)
      if (
        Math.abs(shift) <= SNAP_DISTANCE_M + EPS &&
        (best === null || Math.abs(shift) < Math.abs(best))
      ) {
        best = shift
      }
    }
  }
  return best
}

/**
 * Magnetic snapping while dragging: the prop's edges stick to axis-aligned wall faces it runs
 * along and to neighbouring props' edges (touching side by side or aligned). Returns the
 * snapped centre and which axes snapped (those keep millimetre precision, not the 10 mm grid).
 */
export function magnetSnap(
  item: Pick<LayoutItem, 'id' | 'w' | 'd'> & { rotation?: number | undefined },
  cx: number,
  cz: number,
  others: readonly (Pick<LayoutItem, 'id' | 'cx' | 'cz' | 'w' | 'd'> & {
    rotation?: number | undefined
  })[],
  space: Space,
  fixtures: readonly Fixture[] = [],
): { cx: number; cz: number; snappedX: boolean; snappedZ: boolean } {
  // A tilted prop has no axis-aligned edges: it only goes flush onto a wall it lies parallel to.
  if (itemTilt(item)) {
    const tilted = { w: item.w, d: item.d, rotation: item.rotation ?? 0 }
    const flush =
      fixtureFlushSnap(tilted, [cx, cz], fixtures, SNAP_DISTANCE_M) ??
      wallFlushSnap(tilted, cx, cz, space) ??
      boundaryFlushSnap(tilted, cx, cz, space)
    return flush
      ? { cx: flush.cx, cz: flush.cz, snappedX: true, snappedZ: true }
      : { cx, cz, snappedX: false, snappedZ: false }
  }
  const hw = item.w / 2
  const hd = item.d / 2
  const xLines: Line[] = []
  const zLines: Line[] = []
  for (const { a, b } of wallLines(space)) {
    if (Math.abs(a[0] - b[0]) < EPS) {
      xLines.push({
        at: a[0],
        from: Math.min(a[1], b[1]),
        to: Math.max(a[1], b[1]),
        edges: ['low', 'high'],
      })
    } else if (Math.abs(a[1] - b[1]) < EPS) {
      zLines.push({
        at: a[1],
        from: Math.min(a[0], b[0]),
        to: Math.max(a[0], b[0]),
        edges: ['low', 'high'],
      })
    }
  }
  const wallX = bestShift(cx - hw, cx + hw, cz - hd, cz + hd, xLines)
  const wallZ = bestShift(cz - hd, cz + hd, cx - hw, cx + hw, zLines)
  xLines.length = zLines.length = 0
  // Partition faces only catch the outside edge, so snapping never pulls a prop inside.
  for (const f of fixtures) {
    if (f.outline) {
      for (const { a, b, outward } of fixtureOutlineFaces(fixtureOutline(f))) {
        if (Math.abs(a[0] - b[0]) < EPS) {
          xLines.push({
            at: a[0],
            from: Math.min(a[1], b[1]),
            to: Math.max(a[1], b[1]),
            edges: [outward[0] > 0 ? 'low' : 'high'],
          })
        } else if (Math.abs(a[1] - b[1]) < EPS) {
          zLines.push({
            at: a[1],
            from: Math.min(a[0], b[0]),
            to: Math.max(a[0], b[0]),
            edges: [outward[1] > 0 ? 'low' : 'high'],
          })
        }
      }
      continue
    }
    const rect = fixtureStraightRect(f)
    if (!rect) continue
    const { minX: l, maxX: r, minZ: t, maxZ: b } = rect
    xLines.push(
      { at: l, from: t, to: b, edges: ['high'] },
      { at: r, from: t, to: b, edges: ['low'] },
    )
    zLines.push(
      { at: t, from: l, to: r, edges: ['high'] },
      { at: b, from: l, to: r, edges: ['low'] },
    )
  }
  // A wall-mounted sign or display may project in front of the supporting face.
  // Resolve contact first, retaining neighbour alignment along the free axis.
  const baseX = bestShift(cx - hw, cx + hw, cz - hd, cz + hd, xLines)
  const baseZ = bestShift(cz - hd, cz + hd, cx - hw, cx + hw, zLines)
  if (
    baseX === null &&
    baseZ === null &&
    fixtures.some((f) => f.outline || (f.rotation ?? 0) % 90)
  ) {
    const flush = fixtureFlushSnap(
      { w: item.w, d: item.d, rotation: item.rotation ?? 0 },
      [cx, cz],
      fixtures,
      SNAP_DISTANCE_M,
    )
    if (flush) return { ...flush, snappedX: true, snappedZ: true }
  }
  xLines.length = zLines.length = 0
  for (const o of others) {
    // Tilted neighbours have no axis-aligned edges to line up with.
    if (o.id === item.id || itemTilt(o)) continue
    const [l, r, t, bt] = [o.cx - o.w / 2, o.cx + o.w / 2, o.cz - o.d / 2, o.cz + o.d / 2]
    if (overlaps(cz - hd, cz + hd, t, bt, NEIGHBOUR_M)) {
      xLines.push({ at: l, from: t - NEIGHBOUR_M, to: bt + NEIGHBOUR_M, edges: ['low', 'high'] })
      xLines.push({ at: r, from: t - NEIGHBOUR_M, to: bt + NEIGHBOUR_M, edges: ['low', 'high'] })
    }
    if (overlaps(cx - hw, cx + hw, l, r, NEIGHBOUR_M)) {
      zLines.push({ at: t, from: l - NEIGHBOUR_M, to: r + NEIGHBOUR_M, edges: ['low', 'high'] })
      zLines.push({ at: bt, from: l - NEIGHBOUR_M, to: r + NEIGHBOUR_M, edges: ['low', 'high'] })
    }
  }
  const dx = baseX ?? wallX ?? bestShift(cx - hw, cx + hw, cz - hd, cz + hd, xLines)
  const dz = baseZ ?? wallZ ?? bestShift(cz - hd, cz + hd, cx - hw, cx + hw, zLines)
  // Lease lines are geometric references only. Real walls, bases and neighbours win per axis.
  const boundaryX: Line[] = [],
    boundaryZ: Line[] = []
  for (const { a, b } of wallLines({ ...space, entrances: [], openEdges: [] })) {
    if (Math.abs(a[0] - b[0]) < EPS)
      boundaryX.push({
        at: a[0],
        from: Math.min(a[1], b[1]),
        to: Math.max(a[1], b[1]),
        edges: ['low', 'high'],
      })
    else if (Math.abs(a[1] - b[1]) < EPS)
      boundaryZ.push({
        at: a[1],
        from: Math.min(a[0], b[0]),
        to: Math.max(a[0], b[0]),
        edges: ['low', 'high'],
      })
  }
  const shiftX = dx ?? bestShift(cx - hw, cx + hw, cz - hd, cz + hd, boundaryX)
  const shiftZ = dz ?? bestShift(cz - hd, cz + hd, cx - hw, cx + hw, boundaryZ)
  return {
    cx: shiftX === null ? cx : roundM(cx + shiftX),
    cz: shiftZ === null ? cz : roundM(cz + shiftZ),
    snappedX: shiftX !== null,
    snappedZ: shiftZ !== null,
  }
}
