import { distance, edges, locatePoint, segmentsProperlyCross } from '../geometry/index.ts'
import type { Point } from '../geometry/index.ts'
import type { Camera } from '../schemas/camera.ts'
import type { Space } from '../schemas/space.ts'
import { roundM } from '../units.ts'
import { plan, shift } from './camera-solids.ts'
import type { cameraScene, Vec3 } from './camera-solids.ts'
import type { SceneFrame } from './frame.ts'

type Scene = ReturnType<typeof cameraScene>
type Face = Scene['faces'][number]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
const at = (p: Point, height: number): Vec3 => [roundM(p[0]), roundM(height), roundM(p[1])]
const reverse = (v: Point): Point => [-v[0], -v[1]]
const sideNames = ['', '左墙正视', '右墙正视', '后墙正视']
export const frontNames = ['墙面正视', '隔板正视', '陈列正视', '室内平视'].map((label) =>
  Array.from({ length: 6 }, (_, i) => (i ? label + ' ' + i : '')),
)

/** Probe the face at five columns and three heights. A clear centre alone can
 * still give a picture dominated by a near post or the edge of a partition. */
function visibility(
  eye: Vec3,
  target: Vec3,
  tangent: Point,
  width: number,
  height: number,
  scene: Scene,
) {
  if (!scene.clear(eye, target)) return 0
  let count = 0
  for (const x of [-0.43, -0.22, 0, 0.22, 0.43]) {
    const p = shift(plan(target), tangent, x * width)
    for (const y of [0.24, 0.5, 0.78]) {
      const open = scene.clear(eye, at(p, height * y))
      if (!open && y === 0.5 && Math.abs(x) < 0.3) return 0
      if (open) count++
    }
  }
  return count >= 12 ? count / 15 : 0
}

interface Shot {
  face: Face
  position: Vec3
  target: Vec3
  fovDeg: number
  frameHeight: number
  score: number
}

/** Move the eye and target together so a detour never turns into a diagonal. */
function shotsFor(face: Face, space: Space, scene: Scene, ring: [Point, Point][], aspect: number) {
  const { a, b, normal, height, kind } = face
  const length = distance(a, b)
  const tangent: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const shots: Shot[] = []
  const h = Math.min(height, 3.4)
  const low = kind === '陈列' && h < 1.5
  const targetHeight = low ? h * 0.75 : h * 0.5
  const eyeHeight = low ? Math.min(1.58, targetHeight + 0.72, space.height * 0.72) : targetHeight
  // Allow room for the floor and the full outline in a 3:2 frame.
  const halfFrame = Math.max((length * 0.56) / aspect, h * 0.57, 1.04)
  for (const offset of [0, -0.13, 0.13, -0.25, 0.25, -0.36, 0.36]) {
    const aim = shift(shift(a, tangent, length * (0.5 + offset)), normal, 0.04)
    const target = at(aim, targetHeight)
    if (locatePoint(plan(target), space.boundary) !== 'inside' || !scene.clear(target, target))
      continue
    for (const scale of [1.85, 1.38, 1.02, 0.76, 0.52]) {
      const back = halfFrame * scale
      if (back < 0.8) continue
      const position = at(shift(aim, normal, back), eyeHeight)
      const eye = plan(position)
      if (
        locatePoint(eye, space.boundary) !== 'inside' ||
        ring.some(([p, q]) => segmentsProperlyCross(eye, aim, p, q)) ||
        !scene.clear(position, at(eye, 0.12)) ||
        !scene.clear(position, at(shift(eye, normal, 0.16), eyeHeight))
      )
        continue
      const fovDeg = Math.min(78, Math.round((360 / Math.PI) * Math.atan(1 / scale)))
      const frameHeight = 2 * back * Math.tan((fovDeg * Math.PI) / 360)
      const width = Math.min(length * (1 - 2 * Math.abs(offset)), frameHeight * aspect)
      // Prevent a narrow unobstructed sliver from qualifying as a full wall view.
      if (kind !== '陈列' && width < Math.min(length * 0.6, frameHeight * aspect * 0.52)) continue
      if (kind === '陈列' && frameHeight < h) continue
      const visible = visibility(position, target, tangent, width, h, scene)
      if (!visible) continue
      const coverage = Math.min(1, frameHeight / (2 * halfFrame))
      shots.push({
        face,
        position,
        target,
        fovDeg,
        frameHeight,
        score:
          visible * 4 +
          coverage * 2 -
          Math.abs(offset) * 2 +
          Math.min(length, 5) * 0.14 +
          scale * 0.1,
      })
      if (visible === 1 && scale < 1.2) break
    }
  }
  return shots
}

/** Five interior slots. Prefer a wall on each side of the main entrance, then
 * separate fixtures and display faces. Keep the remaining overview slots intact. */
export function frontViews(
  space: Space,
  frame: SceneFrame,
  scene: Scene,
  center: Point,
  aspect: number,
) {
  const ring = edges(space.boundary)
  const preferred = [
    frame.right,
    reverse(frame.right),
    frame.front,
    reverse(frame.front),
    frame.front,
  ]
  const candidates: Shot[] = []
  for (const kind of ['墙面', '隔板', '陈列'] as const) {
    const faces = scene.faces
      .filter((f) => f.kind === kind)
      .sort((a, b) => distance(b.a, b.b) - distance(a.a, a.b))
      .slice(0, kind === '陈列' ? 24 : 12)
    for (const face of faces) candidates.push(...shotsFor(face, space, scene, ring, aspect))
  }
  const used: Shot[] = []
  return preferred.map((direction, index): Camera | undefined => {
    let best: Shot | undefined
    let score = -Infinity
    for (const s of candidates) {
      // A second shot in the same direction needs a different subject or a tighter crop.
      const facing = dot(s.face.normal, direction)
      const repeat = used.reduce((n, u) => n + Number(u.face.surface === s.face.surface), 0)
      if (
        used.some(
          (u) =>
            dot(u.face.normal, s.face.normal) > 0.98 &&
            distance(plan(u.target), plan(s.target)) <
              Math.max(0.65, distance(s.face.a, s.face.b) * 0.26) &&
            Math.min(u.frameHeight, s.frameHeight) > 0.75 * Math.max(u.frameHeight, s.frameHeight),
        )
      )
        continue
      const kind = s.face.kind
      const priority =
        kind === '墙面' ? 2 : kind === '隔板' ? 1.7 : Math.min(1.35, s.face.height * 0.55)
      // Avoid filling the set with different sides of the same cabinet.
      const narrow = kind === '陈列' && distance(s.face.a, s.face.b) < s.face.height * 0.55
      const value =
        s.score +
        priority +
        (index < 3 ? 2.5 : 1) * facing -
        repeat * 2.3 -
        (narrow ? 2 : 0) -
        (used.at(-1)?.face.surface === s.face.surface ? 2 : 0)
      if (value > score) {
        score = value
        best = s
      }
    }
    const slot = index + 1
    if (best) {
      used.push(best)
      const { face, position, target, fovDeg } = best
      const name =
        face.kind === '墙面' && index < 3 && dot(face.normal, direction) > 0.94
          ? sideNames[slot]!
          : face.kind + '正视 ' + slot
      return { name, position, target, fovDeg, source: 'auto' }
    }
    // A bare, fully open island has no wall or display to aim at. Use the
    // entrance axes for a level room view rather than inventing a wall.
    const target = at(center, Math.min(1.15, space.height * 0.42))
    const depth = index < 2 ? frame.width : frame.depth
    for (const fraction of index === 4 ? [0.25, 0.16] : [0.42, 0.32, 0.2]) {
      const position = at(
        shift(center, direction, depth * fraction),
        Math.min(index === 4 ? 2 : 1.6, space.height * 0.7),
      )
      if (
        locatePoint(plan(position), space.boundary) === 'inside' &&
        scene.clear(position, target) &&
        scene.clear(position, at(plan(position), 0.12)) &&
        !ring.some(([a, b]) => segmentsProperlyCross(plan(position), center, a, b))
      )
        return { name: '室内平视 ' + slot, position, target, fovDeg: 68, source: 'auto' }
    }
    return undefined
  })
}
