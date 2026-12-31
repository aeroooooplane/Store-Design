import {
  fixtureStraightRect,
  isAccessoryCabinet,
  facingAfter,
  turnPoint,
  obbInsidePolygon,
  placedBox,
  EPSILON_M,
  nearestQuarter,
  fixtureOutline,
  fixtureOutlineFaces,
  fixtureFlushSnap,
  itemTilt,
  roundM,
  boundaryFlushSnap,
  wallFlushSnap,
  wallLines,
} from '@store/shared'
import type { Fixture, LayoutItem, Space, FrontAxis } from '@store/shared'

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

type Neighbour = (Pick<LayoutItem, 'id' | 'cx' | 'cz' | 'w' | 'd'> & {
  rotation?: number | undefined
}) &
  Partial<Pick<LayoutItem, 'mount' | 'function'>>

// Cabinet niches are cut from floor items by fixtureSolids. Keep that mount
// and translate the actual front plane, including native +X side cabinets.
function insetCabinet(
  item: Pick<LayoutItem, 'id' | 'w' | 'd'> & {
    rotation?: number | undefined
    h?: number | undefined
  },
  front: Exclude<FrontAxis, 'any'>,
  cx: number,
  cz: number,
  fixtures: readonly Fixture[],
  others: readonly Neighbour[],
) {
  const rotation = item.rotation ?? 0
  const [nx, nz] = turnPoint(...facingAfter(front, 0), rotation)
  const [qx] = facingAfter(front, nearestQuarter(rotation))
  const depth = qx ? item.w : item.d
  const width = qx ? item.d : item.w
  let best: { cx: number; cz: number; gap: number } | undefined
  for (const f of fixtures) {
    if ((item.h ?? 0) > f.h + EPSILON_M) continue
    const polygon = fixtureOutline(f)
    for (const face of fixtureOutlineFaces(polygon)) {
      if (nx * face.outward[0] + nz * face.outward[1] < 0.9999) continue
      const [x, z] = [cx - face.a[0], cz - face.a[1]]
      const along = x * face.tangent[0] + z * face.tangent[1]
      if (along < 0 || along > face.length) continue
      const cross = x * face.outward[0] + z * face.outward[1]
      // Catch approach from outside and retain the recess while passing
      // through the face. Ignore a cabinet already behind the target.
      const shift = cross + depth / 2
      if (shift < -SNAP_DISTANCE_M - EPS || shift > depth + SNAP_DISTANCE_M + EPS) continue
      let slide =
        face.length >= width
          ? Math.max(width / 2, Math.min(face.length - width / 2, along)) - along
          : 0
      if (Math.abs(slide) > SNAP_DISTANCE_M + EPS) continue
      // Preserve side-by-side alignment when sliding along a recessed row.
      if (!slide) {
        let closest = Infinity
        for (const other of others) {
          if (
            other.id === item.id ||
            !other.function ||
            !isAccessoryCabinet({ function: other.function, mount: other.mount })
          )
            continue
          const deltaX = other.cx - cx,
            deltaZ = other.cz - cz
          const side = deltaX * face.tangent[0] + deltaZ * face.tangent[1]
          const across = deltaX * nx + deltaZ * nz + shift
          const axis = turnPoint(1, 0, (other.rotation ?? 0) - nearestQuarter(other.rotation ?? 0))
          const cos = Math.abs(axis[0] * face.tangent[0] + axis[1] * face.tangent[1])
          if (cos > EPS && cos < 1 - EPS) continue
          const span = cos > 0.5 ? other.w : other.d
          const deep = cos > 0.5 ? other.d : other.w
          if (Math.abs(across) >= (depth + deep) / 2) continue
          if (!side) continue
          const correction = side - (Math.sign(side) * (width + span)) / 2
          if (Math.abs(correction) <= SNAP_DISTANCE_M + EPS && Math.abs(correction) < closest) {
            slide = correction
            closest = Math.abs(correction)
          }
        }
      }
      const gap = Math.hypot(shift, slide)
      if (best && best.gap <= gap) continue
      const pos = {
        cx: roundM(cx - shift * face.outward[0] + slide * face.tangent[0]),
        cz: roundM(cz - shift * face.outward[1] + slide * face.tangent[1]),
      }
      if (obbInsidePolygon(placedBox({ ...pos, w: item.w, d: item.d, rotation }), polygon))
        best = { ...pos, gap }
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
  item: Pick<LayoutItem, 'id' | 'w' | 'd'> &
    Partial<Pick<LayoutItem, 'function' | 'h' | 'mount'>> & { rotation?: number | undefined },
  cx: number,
  cz: number,
  others: readonly Neighbour[],
  space: Space,
  fixtures: readonly Fixture[] = [],
  front?: FrontAxis | null,
): { cx: number; cz: number; snappedX: boolean; snappedZ: boolean } {
  if (
    front &&
    front !== 'any' &&
    item.function &&
    isAccessoryCabinet({ function: item.function, mount: item.mount })
  ) {
    const inset = insetCabinet(item, front, cx, cz, fixtures, others)
    if (inset) return { cx: inset.cx, cz: inset.cz, snappedX: true, snappedZ: true }
  }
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
