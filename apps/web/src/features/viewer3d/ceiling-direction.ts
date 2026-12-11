import { distance, edges, itemCorners, mainEntrance, sceneFrame } from '@store/shared'
import type { LayoutItem, Point, Space } from '@store/shared'

/** Plan degrees start at +X and turn clockwise towards +Z. */
function normalAngle(angle: number) {
  return ((angle % 180) + 180) % 180
}

function fallbackAngle(space: Space) {
  const first = mainEntrance(space)
  const longest = first
    ? undefined
    : edges(space.boundary).reduce<[Point, Point] | undefined>(
        (best, edge) => (!best || distance(...edge) > distance(...best) ? edge : best),
        undefined,
      )
  const frame = longest
    ? sceneFrame({
        ...space,
        entrances: [{ kind: 'main', a: [...longest[0]], b: [...longest[1]] }],
      })
    : sceneFrame(space)
  const [x, z] = space.ceilingLayout?.direction === 'parallel' ? frame.right : frame.front
  return normalAngle((Math.atan2(z, x) * 180) / Math.PI)
}

export function ceilingAngle(space: Space, items: readonly LayoutItem[]) {
  const layout = space.ceilingLayout
  if (layout?.angle !== undefined) return normalAngle(layout.angle)
  if (layout?.direction) return fallbackAngle(space)
  const xs = space.boundary.map(([x]) => x)
  const zs = space.boundary.map(([, z]) => z)
  const center: Point = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...zs) + Math.max(...zs)) / 2,
  ]
  const table = items
    .filter(({ function: kind, w, d }) => kind === 'island_table' && Math.abs(w - d) > 0.001)
    .sort(
      (a, b) =>
        distance([a.cx, a.cz], center) - distance([b.cx, b.cz], center) || a.id.localeCompare(b.id),
    )[0]
  if (!table) return fallbackAngle(space)
  const [a, b, c] = itemCorners(table)
  const from = distance(a, b) >= distance(b, c) ? a : b
  const to = from === a ? b : c
  return normalAngle((Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI)
}
