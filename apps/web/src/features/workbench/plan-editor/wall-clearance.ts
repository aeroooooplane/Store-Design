import {
  EPSILON_M,
  ON_WALL_M,
  embeddedWall,
  facingAfter,
  fixtureCorners,
  isDisplayPanel,
  itemMount,
  mountedWall,
  obbCorners,
  placedBox,
  roundM,
  supportsPiece,
  validateLayout,
} from '@store/shared'
import type { Fixture, FrontAxis, LayoutItem, Point, Space, WallFace } from '@store/shared'

type Interval = [number, number]
export type WallClearance =
  { position: { cx: number; cz: number }; length: number } | { reason: string }

const coordinate = (point: Point, along: WallFace['along']) => (along === 'x' ? point[0] : point[1])

function lineAt(face: WallFace, at: number) {
  const across = face.along === 'x' ? 'z' : 'x'
  const start = coordinate(face.a, face.along)
  const end = coordinate(face.b, face.along)
  const t = (at - start) / (end - start)
  return coordinate(face.a, across) + t * (coordinate(face.b, across) - coordinate(face.a, across))
}

function sameFace(a: WallFace, b: WallFace, at: number) {
  return (
    a.along === b.along &&
    a.edge === b.edge &&
    a.fixtureId === b.fixtureId &&
    a.inward[0] === b.inward[0] &&
    a.inward[1] === b.inward[1] &&
    Math.abs(lineAt(a, at) - lineAt(b, at)) <= ON_WALL_M
  )
}

/** The current gap on the same visible wall skin; height and installation are left untouched. */
export function wallClearanceCenter(
  item: LayoutItem,
  space: Space,
  items: readonly LayoutItem[],
  fixtures: readonly Fixture[] = [],
  front: FrontAxis | null = null,
): WallClearance {
  if (!isDisplayPanel(item)) return { reason: '仅广告机和灯箱支持净空居中' }
  if (item.locked) return { reason: '请先解锁模型' }
  const mount = itemMount(item)
  if (mount !== 'wall' && mount !== 'embedded')
    return { reason: '先将模型吸附到墙面或隔板，再进行净空居中' }
  const face =
    mount === 'embedded'
      ? embeddedWall(item, space, fixtures, items)
      : mountedWall(item, space, fixtures, items)
  if (!face) return { reason: '先将模型完整吸附到可用的直墙面或隔板' }
  const facing = facingAfter(front && front !== 'any' ? front : '+Z', item.rotation)
  if (facing[0] * face.inward[0] + facing[1] * face.inward[1] < 0.99)
    return { reason: '模型朝向与当前墙面不一致，请重新吸附' }
  const at = face.along === 'x' ? item.cx : item.cz
  const length = face.along === 'x' ? item.w : item.d
  const lo = Math.min(coordinate(face.a, face.along), coordinate(face.b, face.along))
  const hi = Math.max(coordinate(face.a, face.along), coordinate(face.b, face.along))
  const blocked: Interval[] = [...face.open]
  const interval = (points: readonly Point[]): Interval => {
    const values = points.map((point) => coordinate(point, face.along))
    return [Math.min(...values), Math.max(...values)]
  }
  const distanceFromFace = (point: Point) => {
    const across = face.along === 'x' ? 'z' : 'x'
    const normal = face.along === 'x' ? face.inward[1] : face.inward[0]
    return (coordinate(point, across) - lineAt(face, coordinate(point, face.along))) * normal
  }
  for (const other of items) {
    if (other.id === item.id) continue
    const points = obbCorners(placedBox(other))
    if (itemMount(other) === 'floor') {
      // A cabinet set a few centimetres off the wall still occupies that wall's composition.
      const depths = points.map(distanceFromFace)
      if (Math.min(...depths) > 0.1 + EPSILON_M || Math.max(...depths) < -EPSILON_M) continue
    } else {
      const otherFace =
        itemMount(other) === 'embedded'
          ? embeddedWall(other, space, fixtures, items)
          : mountedWall(other, space, fixtures, items)
      if (!otherFace || !sameFace(face, otherFace, at)) continue
    }
    blocked.push(interval(points))
  }
  const panelDepths = obbCorners(placedBox(item)).map(distanceFromFace)
  const minDepth = Math.min(0, ...panelDepths)
  const maxDepth = Math.max(0.1, ...panelDepths)
  const occupiesWallSide = (points: readonly Point[]) => {
    const depths = points.map(distanceFromFace)
    return (
      Math.min(...depths) <= maxDepth + EPSILON_M && Math.max(...depths) >= minDepth - EPSILON_M
    )
  }
  for (const obstacle of space.obstacles) {
    if (occupiesWallSide(obstacle.polygon)) blocked.push(interval(obstacle.polygon))
  }
  for (const fixture of fixtures) {
    if (fixture.id === face.fixtureId) continue
    const points = fixtureCorners(fixture)
    if (occupiesWallSide(points)) blocked.push(interval(points))
  }
  // Merge projections, then use only the gap containing this model's current centre.
  const cuts = blocked
    .map(([a, b]): Interval => [Math.max(lo, a), Math.min(hi, b)])
    .filter(([a, b]) => b - a > EPSILON_M)
    .sort((a, b) => a[0] - b[0])
  let start = lo
  const gaps: Interval[] = []
  for (const [a, b] of cuts) {
    if (a > start + EPSILON_M) gaps.push([start, a])
    start = Math.max(start, b)
  }
  if (hi > start + EPSILON_M) gaps.push([start, hi])
  const gap = gaps.find(([a, b]) => at >= a - EPSILON_M && at <= b + EPSILON_M)
  if (!gap) return { reason: '当前位置与其他内容横向重叠，请先移入要居中的净空' }
  if (gap[1] - gap[0] < length - EPSILON_M) return { reason: '当前净空长度不足以容纳该模型' }
  if (at - length / 2 < gap[0] - EPSILON_M || at + length / 2 > gap[1] + EPSILON_M)
    return { reason: '当前位置与其他内容横向重叠，请先移入要居中的净空' }
  const centre = (gap[0] + gap[1]) / 2
  if (!supportsPiece(face, centre, length, item.elevation ?? 0, item.h))
    return { reason: '居中位置的墙面不能完整支撑该模型' }
  const shiftAcross = lineAt(face, centre) - lineAt(face, at)
  const position = {
    cx: roundM(face.along === 'x' ? centre : item.cx + shiftAcross),
    cz: roundM(face.along === 'z' ? centre : item.cz + shiftAcross),
  }
  const issue = validateLayout(space, {
    schemaVersion: 3,
    items: items.map((entry) => (entry.id === item.id ? { ...item, ...position } : entry)),
    fixtures: [...fixtures],
    planning: null,
  }).find((entry) => entry.severity === 'error' && entry.itemIds.includes(item.id))
  if (issue) return { reason: '居中位置不可用：' + issue.message }
  return { position, length: roundM(gap[1] - gap[0]) }
}
