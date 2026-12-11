import { facadePoint, reviewFacadeConfig } from '../facade/forms.ts'
import type { FacadeSection } from '../facade/forms.ts'
import { nearestQuarter } from '../geometry/obb.ts'
import type { Point } from '../geometry/types.ts'
import { facingAfter } from '../planner/orientation.ts'
import type { FrontAxis } from '../schemas/asset.ts'
import type { Layout, LayoutItem } from '../schemas/layout.ts'
import type { Space } from '../schemas/space.ts'
import { EPSILON_M, roundM } from '../units.ts'

type Anchor = NonNullable<LayoutItem['facadeMount']>
type Face = Pick<FacadeSection, 'frame' | 'thickness' | 'fasciaBottom' | 'fasciaHeight'>
type PlacementPoint = {
  point: Point
  normal?: Point
  height?: number
  onFacade?: boolean
}

function dot(a: readonly [number, number], b: readonly [number, number]) {
  return a[0] * b[0] + a[1] * b[1]
}

function local(face: Face, point: Point) {
  const offset: Point = [point[0] - face.frame.origin[0], point[1] - face.frame.origin[1]]
  return { along: dot(offset, face.frame.direction), across: dot(offset, face.frame.outward) }
}

/** The fascia footprint and height are independent of the SI finish and market artwork. */
function faces(space: Space): Face[] {
  if (!space.facade) return []
  return (reviewFacadeConfig(space, space.facade, 'SI1.0', 'domestic')?.sections ?? []).flatMap(
    (section): Face[] => {
      const original = section.frame
      const frame: Face['frame'] = section.inwardFacing
        ? {
            ...original,
            origin: facadePoint(original, original.width),
            direction: [-original.direction[0], -original.direction[1]],
            outward: [-original.outward[0], -original.outward[1]],
          }
        : original
      const result: Face[] = [{ ...section, frame }]
      function below(from: number, to: number, bottom: number) {
        if (to - from < EPSILON_M || section.fasciaBottom - bottom < EPSILON_M) return
        result.push({
          frame: { ...frame, origin: facadePoint(frame, from), width: to - from },
          thickness: section.thickness,
          fasciaBottom: bottom,
          fasciaHeight: section.fasciaBottom - bottom,
        })
      }
      if (!section.beamOnly) {
        let edge = 0
        for (const opening of section.openings) {
          below(edge, opening.start, 0)
          below(opening.start, opening.end, opening.height)
          edge = opening.end
        }
        below(edge, frame.width, 0)
      }
      if (section.posts) {
        below(0, section.posts, 0)
        below(frame.width - section.posts, frame.width, 0)
      }
      return result
    },
  )
}

function matches(face: Face, anchor: Anchor) {
  const at = local(face, anchor.point)
  return (
    dot(face.frame.outward, anchor.outward) > 0.999 &&
    Math.abs(at.across) < 0.003 &&
    at.along >= -0.003 &&
    at.along <= face.frame.width + 0.003
  )
}

function position(face: Face, base: Point, halfDepth: number, recess: number) {
  const depth = face.thickness - Math.min(recess, Math.max(0, face.thickness - 0.01)) + halfDepth
  return {
    cx: roundM(base[0] + depth * face.frame.outward[0]),
    cz: roundM(base[1] + depth * face.frame.outward[1]),
  }
}

/** Canonical centre for an attached LOGO. The anchor stays on the lease line when thickness changes. */
export function resolveFacadeMountedItem(item: LayoutItem, space: Space): LayoutItem {
  const anchor = item.facadeMount
  if (item.mount !== 'wall' || !anchor) return item
  const face = faces(space).find((candidate) => matches(candidate, anchor))
  if (!face) return item
  const offset = local(face, [item.cx, item.cz]).along
  const base = facadePoint(face.frame, offset)
  const placed = position(
    face,
    base,
    (anchor.depthAxis === 'x' ? item.w : item.d) / 2,
    anchor.recess,
  )
  return placed.cx === item.cx && placed.cz === item.cz ? item : { ...item, ...placed }
}

export function hasFacadeMount(item: LayoutItem, space: Space) {
  const anchor = item.facadeMount
  if (item.mount !== 'wall' || !anchor) return false
  return faces(space).some((face) => {
    if (!matches(face, anchor)) return false
    const at = local(face, [item.cx, item.cz]).along
    const half = (anchor.depthAxis === 'x' ? item.d : item.w) / 2
    const bottom = item.elevation ?? 0
    return (
      at - half >= -0.002 &&
      at + half <= face.frame.width + 0.002 &&
      bottom >= face.fasciaBottom - EPSILON_M &&
      bottom + item.h <= face.fasciaBottom + face.fasciaHeight + EPSILON_M
    )
  })
}

export function resolveFacadeMounts(layout: Layout, space: Space): Layout {
  if (!space.facade || !layout.items.some((item) => item.facadeMount)) return layout
  const items = layout.items.map((item) => resolveFacadeMountedItem(item, space))
  return items.some((item, i) => layout.items[i] !== item) ? { ...layout, items } : layout
}

/** Snap a wall LOGO to the fascia, keeping a manual height when it still fits. */
export function snapLogoToFacade(
  item: LayoutItem,
  space: Space,
  hit: PlacementPoint,
  front: FrontAxis | null,
  reach: number,
) {
  const native = facingAfter(front && front !== 'any' ? front : '+Z', 0)
  let closest: { placement: LayoutItem; gap: number; heightShift: number } | null = null
  for (const face of faces(space)) {
    const { outward, width } = face.frame
    if (hit.normal && dot(outward, hit.normal) < 0.96) continue
    const { along, across } = local(face, hit.point)
    if (along < -0.003 || along > width + 0.003) continue
    const bottom = face.fasciaBottom
    const top = bottom + face.fasciaHeight
    if (item.h > top - bottom + EPSILON_M) continue
    if (hit.height !== undefined && (hit.height < bottom - 0.003 || hit.height > top + 0.003))
      continue

    const angle = Math.atan2(native[0] * outward[1] - native[1] * outward[0], dot(native, outward))
    const rotation = (Math.round(((angle * 180) / Math.PI + 360) * 1000) / 1000) % 360
    const size =
      (nearestQuarter(item.rotation) - nearestQuarter(rotation)) % 180 === 0
        ? { w: item.w, d: item.d }
        : { w: item.d, d: item.w }
    const nativeDepthX = Math.abs(native[0]) > 0.5
    const depthAxis = nativeDepthX === (nearestQuarter(rotation) % 180 === 0) ? 'x' : 'z'
    const depth = depthAxis === 'x' ? size.w : size.d
    const half = (depthAxis === 'x' ? size.d : size.w) / 2
    if (2 * half > width + EPSILON_M) continue
    const retained = item.facadeMount && matches(face, item.facadeMount)
    const recess = hit.onFacade
      ? Math.min(1, roundM(Math.max(0, face.thickness - across)))
      : retained
        ? item.facadeMount!.recess
        : 0
    const surfaceGap = Math.abs(face.thickness - recess - across)
    if (surfaceGap > reach + depth / 2) continue
    const planePoint = facadePoint(face.frame, Math.max(half, Math.min(width - half, along)))
    const elevation =
      hit.height === undefined && retained && item.elevation !== undefined
        ? Math.max(bottom, Math.min(top - item.h, item.elevation))
        : Math.max(bottom, Math.min(top - item.h, (hit.height ?? (bottom + top) / 2) - item.h / 2))
    // A jamb and its fascia can share the same outer plane. Stay in the current height band
    // when both pieces are equally close to the pointer.
    const heightShift =
      retained && item.elevation !== undefined ? Math.abs(elevation - item.elevation) : 0
    if (
      closest &&
      (closest.gap < surfaceGap - EPSILON_M ||
        (Math.abs(closest.gap - surfaceGap) <= EPSILON_M && closest.heightShift <= heightShift))
    )
      continue
    closest = {
      gap: surfaceGap,
      heightShift,
      placement: {
        ...item,
        ...size,
        ...position(face, planePoint, depth / 2, recess),
        rotation,
        mount: 'wall',
        elevation: roundM(elevation),
        facadeMount: { point: [...planePoint], outward: [...outward], depthAxis, recess },
      },
    }
  }
  return closest?.placement ?? null
}
