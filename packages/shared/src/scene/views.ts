import {
  distance,
  edges,
  interiorPoint,
  locatePoint,
  segmentsProperlyCross,
} from '../geometry/index.ts'
import type { Point } from '../geometry/index.ts'
import type { ShopType } from '../enums.ts'
import type { Camera } from '../schemas/camera.ts'
import type { Layout } from '../schemas/layout.ts'
import { openingPieces } from '../schemas/space.ts'
import type { Space } from '../schemas/space.ts'
import { roundM } from '../units.ts'
import { frontViews, frontNames } from './wall-views.ts'
import { sceneFrame } from './frame.ts'
import type { SceneFrame } from './frame.ts'
import { cameraScene, plan, shift } from './camera-solids.ts'
import type { Vec3 } from './camera-solids.ts'

export { mainEntrance, sceneFrame } from './frame.ts'
export type { SceneFrame } from './frame.ts'

export const VIEW_ASPECT = 1.5
export const DEFAULT_VIEW_NAMES = [
  '正面全景',
  '左墙正视',
  '右墙正视',
  '后墙正视',
  '陈列正视 4',
  '墙面正视 5',
  '室内高位',
  '入口方向',
] as const
const zoneNames = [
  '正面全景',
  '入口左斜视',
  '入口右斜视',
  '室内右后方',
  '室内左后方',
  '室内回望',
  '室内高位',
  '入口方向',
] as const
const islandNames = [
  '正面鸟瞰',
  '左前方',
  '右前方',
  '右后方',
  '左后方',
  '背面鸟瞰',
  '顶部俯视',
  '入口方向',
]
const indoorNames = [
  '室内正视',
  '室内左前方',
  '室内右前方',
  '室内右后方',
  '室内左后方',
  '室内回望',
  '室内高位',
  '室内侧视',
]
const roofNames = indoorNames.map((_, i) => '顶部概览 ' + (i + 1))
const presets = [islandNames, DEFAULT_VIEW_NAMES, zoneNames, indoorNames, roofNames, ...frontNames]

export function defaultCameraIndex(camera: Camera) {
  if (camera.source !== 'auto' || camera.background) return -1
  for (const names of presets) {
    const i = names.findIndex((name) => name === camera.name)
    if (i >= 0) return i
  }
  return -1
}

/** Keep manual, aligned and renamed views intact. Old copies may have compacted sort indices. */
export function refreshDefaultCamera(camera: Camera, defaults: Camera[]): Camera {
  const replacement = defaults[defaultCameraIndex(camera)]
  return replacement ? { ...camera, ...replacement } : camera
}

const vec = (p: Point, y: number): Vec3 => [roundM(p[0]), roundM(y), roundM(p[1])]
const pose = (name: string, position: Vec3, target: Vec3, fovDeg: number): Camera => ({
  name,
  position,
  target,
  fovDeg,
  source: 'auto',
})
type Clear = ReturnType<typeof cameraScene>['clear']

/** The optical axis crosses the chosen opening even in oblique views. Stop before
 * the first concavity, partition or display that would hide the middle of the image. */
function through(space: Space, f: SceneFrame, clear: Clear, back: number, slope = 0) {
  const outward = shift(f.front, f.right, slope)
  const start = shift(f.entrance, outward, -0.04)
  if (locatePoint(start, space.boundary) !== 'inside') return
  const ring = edges(space.boundary)
  const eye = vec(shift(f.entrance, outward, back), Math.min(1.65, space.height * 0.6))
  if (locatePoint(plan(eye), space.boundary) !== 'outside') return
  for (let step = 15; step >= 1; step--) {
    const end = shift(f.entrance, outward, (-f.depth * step) / 20)
    const target = vec(end, Math.min(1.35, space.height * 0.45))
    if (
      locatePoint(plan(target), space.boundary) !== 'inside' ||
      ring.some(([a, b]) => segmentsProperlyCross(start, end, a, b)) ||
      !clear(eye, target)
    )
      continue
    return { eye, target }
  }
  return undefined
}

function entranceView(space: Space, shop: ShopType, scene: ReturnType<typeof cameraScene>) {
  const legacyIsland = shop === 'island' && !space.shopType
  const candidates = [
    ...space.entrances.map((e) => ({ ...e, priority: e.kind === 'main' ? 0 : 1 })),
    ...[...space.openEdges, ...scene.openings].map((e) => ({ ...e, priority: 1 })),
    ...(legacyIsland ? edges(space.boundary).map(([a, b]) => ({ a, b, priority: 2 })) : []),
  ]
    .flatMap(({ a, b, priority }) => {
      const pieces = openingPieces(space, { a, b }) ?? []
      const length = pieces.reduce((sum, p) => sum + distance(p.a, p.b), 0)
      if (length < 0.1) return []
      // Use the arc midpoint first, then individual straight runs if the chord looks outside.
      const runs = pieces.length === 1 ? [{ a, b }] : [{ a, b }, ...pieces]
      return runs.map((run, i) => ({
        ...run,
        priority,
        length: i === 0 ? length : distance(run.a, run.b),
      }))
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        roundM(b.length) - roundM(a.length) ||
        b.a[1] + b.b[1] - (a.a[1] + a.b[1]) ||
        a.a[0] + a.b[0] - (b.a[0] + b.b[0]),
    )
  for (const { a, b } of candidates) {
    const frame = sceneFrame({ ...space, entrances: [{ a: [...a], b: [...b], kind: 'main' }] })
    let short: { f: SceneFrame; view: { eye: Vec3; target: Vec3 } } | undefined
    // A column can split an otherwise valid opening. Try either side before abandoning it.
    for (const offset of [0, -0.22, 0.22, -0.38, 0.38]) {
      const f =
        offset === 0
          ? frame
          : { ...frame, entrance: shift(frame.entrance, frame.right, distance(a, b) * offset) }
      if (offset && locatePoint(f.entrance, space.boundary) !== 'boundary') continue
      for (const back of [0.8, 0.4, 0.18]) {
        const view = through(space, f, scene.clear, back)
        if (!view) continue
        const reach = distance(plan(view.target), f.entrance)
        if (reach >= Math.min(1.8, f.depth * 0.45)) return { f, view }
        if (!short || reach > distance(plan(short.view.target), short.f.entrance))
          short = { f, view }
        break
      }
    }
    if (short) return short
  }
  return undefined
}

const directions = [
  [0, 1],
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
  [0, -1],
  [0, 1],
  [-1, 0],
] as const

/** Use points inside the actual room, not the bounding rectangle. Choose a long,
 * unobstructed sight line in each requested quadrant, below even a closed ceiling. */
function roomViews(space: Space, f: SceneFrame, center: Point, clear: Clear) {
  const points = [center]
  for (let x = -4; x <= 4; x++)
    for (let z = -4; z <= 4; z++) {
      const p = shift(shift(f.center, f.right, x * f.width * 0.105), f.front, z * f.depth * 0.105)
      if (locatePoint(p, space.boundary) === 'inside') points.push(p)
    }
  const targets = points
    .map((p) => vec(p, Math.min(space.height * 0.4, 1.16)))
    .filter((p) => clear(p, p))
    .sort((a, b) => distance(plan(a), center) - distance(plan(b), center))
  return (i: number) => {
    const [x, z] = directions[i]!
    const dir = shift([f.right[0] * x, f.right[1] * x], f.front, z)
    const high = i === 6
    const height = high ? space.height * 0.84 : Math.min(space.height * 0.65, 1.75)
    let best: Camera | undefined
    let score = -Infinity
    for (const target of targets.slice(0, 12)) {
      for (const p of points) {
        const eye = vec(p, height)
        const dx = eye[0] - target[0],
          dz = eye[2] - target[2]
        const along = dx * dir[0] + dz * dir[1]
        const across = Math.abs(dx * dir[1] - dz * dir[0])
        const value =
          (high ? -Math.abs(along - f.depth * 0.34) - across : along - 0.8 * across) -
          distance(plan(target), center) * 1.6
        if (value <= score || (!high && Math.hypot(dx, dz) < 0.2) || !clear(eye, target)) continue
        best = pose(indoorNames[i]!, eye, target, high ? 82 : 76)
        score = value
      }
    }
    if (best) return best
    // A tall display can fill every sampled target at eye level. Look down from
    // the remaining air above it, never place an unchecked camera through a wall.
    for (const p of points) {
      const eye = vec(shift(p, f.front, 0.01), space.height * 0.86)
      const target = vec(p, space.height * 0.8)
      if (clear(eye, target)) return pose(indoorNames[i]!, eye, target, 90)
    }
    // No usable interior (e.g. a full-height shaft covering the entire lease).
    const span = Math.max(f.width, f.depth)
    return pose(
      roofNames[i]!,
      vec(shift(center, f.front, span * 0.12), space.height + span * 1.4),
      vec(center, space.height + 0.3),
      55,
    )
  }
}

export function defaultCameras(
  space: Space,
  projectShop?: ShopType,
  layout?: Layout | null,
): Camera[] {
  const shop = space.shopType ?? projectShop ?? 'side_hall'
  const scene = cameraScene(space, shop, layout)
  const entry = entranceView(space, shop, scene)
  const f = entry?.f ?? sceneFrame({ ...space, entrances: [] })
  const center = interiorPoint(space.boundary, { prefer: f.center })
  const indoor = roomViews(space, f, center, scene.clear)
  const span = Math.max(f.width, f.depth)
  const fronts = shop === 'zone' ? [] : frontViews(space, f, scene, center, VIEW_ASPECT)
  return zoneNames.map((name, i) => {
    if (i >= 1 && i <= 5 && shop !== 'zone') return fronts[i - 1] ?? indoor(i)
    if (i === 7) return entry ? pose(name, entry.view.eye, entry.view.target, 72) : indoor(i)
    if (shop === 'island' && entry) {
      const offset = shift(f.center, f.front, (i === 6 ? 0.001 : 1.3) * f.depth)
      const target = vec(center, Math.min(1.15, space.height * 0.4))
      for (const rise of [i === 6 ? 2.4 : 1.15, 1.65, 2.1]) {
        const eye = vec(offset, span * rise)
        for (const at of [
          target,
          vec(center, space.height * 0.72),
          vec(center, space.height * 0.9),
        ]) {
          if (scene.clear(eye, at)) return pose(islandNames[i]!, eye, at, 48)
        }
      }
    } else if (entry && i < 3) {
      const side = directions[i]![0]
      // Fit both ends of the façade, even for off-centre openings.
      const halfWidth = Math.max(
        ...space.boundary.map(([x, z]) =>
          Math.abs((x - f.entrance[0]) * f.right[0] + (z - f.entrance[1]) * f.right[1]),
        ),
      )
      const back = side
        ? Math.min(2, f.width * 0.32)
        : Math.max(
            (halfWidth + 0.35) / (VIEW_ASPECT * Math.tan((26 * Math.PI) / 180)),
            space.height * 1.25,
          )
      for (const slope of side ? [0.58, 0.32, 0.16] : [0]) {
        const shot = through(space, f, scene.clear, back, slope * side)
        if (shot) return pose(name, shot.eye, shot.target, side ? 68 : 52)
      }
    }
    return indoor(i)
  })
}
