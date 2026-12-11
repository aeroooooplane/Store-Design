import * as THREE from 'three'
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js'
import {
  WALL_THICKNESS_M,
  distance,
  facadePoint,
  facadeWordmark,
  facadeWallSpace,
  locatePoint,
  polygonArea,
  reviewFacadeConfig,
  wallBaseFinishAppearance,
  wallSegments,
} from '@store/shared'
import type { FacadeSection, Market, Point, ShopType, SiStyle, Space } from '@store/shared'
import { facadeColors, sectionPieces } from '../facade/appearance.ts'
import { prism } from './scene-geometry.ts'

function panelMaterial(siStyle: SiStyle) {
  return new THREE.MeshStandardMaterial(wallBaseFinishAppearance(siStyle))
}

function buildSection(section: FacadeSection, siStyle: SiStyle, market: Market) {
  const root = new THREE.Group()
  const { frame } = section
  root.position.set(frame.origin[0], 0, frame.origin[1])
  root.rotation.y = Math.atan2(-frame.direction[1], frame.direction[0])
  const colors = facadeColors(siStyle)
  const offset = section.inwardFacing ? 0 : section.thickness
  const inside = section.inwardFacing ? -section.thickness : 0
  const usableInset = Math.max(0, section.thickness - 0.01)
  for (const p of sectionPieces({
    ...section,
    screenInset: Math.min(section.screenInset, usableInset),
  })) {
    const material =
      p.finish === 'screen' || p.finish === 'light'
        ? new THREE.MeshBasicMaterial({ color: colors[p.finish] })
        : p.finish === 'panel'
          ? panelMaterial(siStyle)
          : new THREE.MeshStandardMaterial({
              color: colors[p.finish],
              roughness: p.finish === 'trim' ? 0.45 : 0.63,
              metalness: p.finish === 'trim' || siStyle === 'SI1.0' ? 0.32 : 0.12,
            })
    const face = offset + p.front
    const back = p.finish === 'light' ? face - p.depth : inside
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, face - back), material)
    mesh.position.set(p.x + p.w / 2, p.y + p.h / 2, (face + back) / 2)
    mesh.receiveShadow = true
    mesh.userData['facadeFinish'] = p.finish
    mesh.userData['facadePlacement'] =
      p.finish === 'panel' || p.finish === 'screen' || p.finish === 'display' || p.finish === 'trim'
    root.add(mesh)
  }
  if (section.logos.length === 0) return root

  const art = facadeWordmark(market)
  const markup = art.paths
    .map(
      (shape) =>
        '<path d="' + shape.d + '" fill-rule="' + (shape.evenOdd ? 'evenodd' : 'nonzero') + '"/>',
    )
    .join('')
  const source = new SVGLoader().parse(
    '<svg xmlns="http://www.w3.org/2000/svg">' + markup + '</svg>',
  )
  const shapes = source.paths.flatMap((p) => p.toShapes())
  for (const spec of section.logos) {
    const scale = spec.height / art.height
    const body = new THREE.ExtrudeGeometry(shapes, {
      depth: 0.025 / scale,
      bevelEnabled: false,
      curveSegments: 8,
    })
    body.scale(scale, -scale, scale)
    const face = new THREE.MeshStandardMaterial({
      color: '#fffdfa',
      emissive: '#fff9ed',
      emissiveIntensity: 0.58,
      side: THREE.DoubleSide,
    })
    const sides = new THREE.MeshStandardMaterial({
      color: '#a0a2a5',
      roughness: 0.6,
      side: THREE.DoubleSide,
    })
    const logo = new THREE.Mesh(body, [face, sides])
    const width = art.width * scale
    logo.position.set(spec.center - width / 2, spec.top, offset + 0.008)
    logo.rotation.x = spec.tilt ?? 0
    logo.userData['facadeFinish'] = 'logo'
    root.add(logo)
    if (section.beamOnly) {
      const drop = section.fasciaBottom - spec.top
      if (drop > 0.001) {
        for (const at of [0.26, 0.74]) {
          const pin = new THREE.Mesh(
            new THREE.CylinderGeometry(0.006, 0.006, drop, 8),
            new THREE.MeshStandardMaterial({ color: colors.trim, metalness: 0.4 }),
          )
          pin.position.set(spec.center + width * (at - 0.5), spec.top + drop / 2, offset + 0.017)
          root.add(pin)
        }
      }
    }
  }
  return root
}

/** Two sections that meet at a rounded or sharp exterior corner need a solid fascia return. */
function addCornerReturns(
  root: THREE.Group,
  sections: FacadeSection[],
  boundary: Space['boundary'],
  si: SiStyle,
) {
  const ends = (section: FacadeSection) => [
    section.frame.origin,
    facadePoint(section.frame, section.frame.width),
  ]
  for (const [i, a] of sections.entries()) {
    for (const b of sections.slice(i + 1)) {
      const join = ends(a).find((point) => ends(b).some((end) => distance(point, end) <= 0.003))
      if (!join) continue
      const bottom = Math.max(a.fasciaBottom, b.fasciaBottom)
      const top = Math.min(a.fasciaBottom + a.fasciaHeight, b.fasciaBottom + b.fasciaHeight)
      if (top - bottom < 0.001) continue
      const face = (section: FacadeSection): Point => {
        const depth = section.thickness
        return [
          join[0] + section.frame.outward[0] * depth,
          join[1] + section.frame.outward[1] * depth,
        ]
      }
      const p = face(a)
      const q = face(b)
      const wedge = [join, p, q]
      const centre: Point = [(join[0] + p[0] + q[0]) / 3, (join[1] + p[1] + q[1]) / 3]
      if (polygonArea(wedge) < 1e-5 || locatePoint(centre, boundary) !== 'outside') continue
      const mesh = new THREE.Mesh(prism(wedge, bottom, top - bottom), panelMaterial(si))
      mesh.userData['facadeFinish'] = 'panel'
      root.add(mesh)
    }
  }
}

function wallReturnFootprint(
  at: Point,
  facadeNormal: Point,
  wallNormal: Point,
  depth: number,
  boundary: Space['boundary'],
): Point[] | null {
  const alignment = facadeNormal[0] * wallNormal[0] + facadeNormal[1] * wallNormal[1]
  const determinant = 1 - alignment ** 2
  if (determinant < 1e-9) return null
  const a = (depth - alignment * WALL_THICKNESS_M) / determinant
  const b = (WALL_THICKNESS_M - alignment * depth) / determinant
  const facadeOuter: Point = [at[0] + depth * facadeNormal[0], at[1] + depth * facadeNormal[1]]
  const wallOuter: Point = [
    at[0] + WALL_THICKNESS_M * wallNormal[0],
    at[1] + WALL_THICKNESS_M * wallNormal[1],
  ]
  // Intersection of the two exterior face lines. Very sharp corners get a bounded bevel.
  const join: Point = [
    at[0] + a * facadeNormal[0] + b * wallNormal[0],
    at[1] + a * facadeNormal[1] + b * wallNormal[1],
  ]
  const footprint =
    distance(at, join) <= 4 * Math.max(depth, WALL_THICKNESS_M)
      ? [at, facadeOuter, join, wallOuter]
      : [at, facadeOuter, wallOuter]
  const centre: Point = [
    (at[0] + facadeOuter[0] + wallOuter[0]) / 3,
    (at[1] + facadeOuter[1] + wallOuter[1]) / 3,
  ]
  return polygonArea(footprint) >= 1e-5 && locatePoint(centre, boundary) === 'outside'
    ? footprint
    : null
}

function addWallReturns(
  root: THREE.Group,
  sections: FacadeSection[],
  space: Space,
  shop: ShopType,
  si: SiStyle,
) {
  // Work from the walls actually left after cladding so a neighbouring entrance never gains a wall.
  const walls = wallSegments(facadeWallSpace(space, shop), shop)
  if (!walls.length) return
  for (const section of sections) {
    const { frame } = section
    const pieces = sectionPieces({
      ...section,
      screenInset: Math.min(section.screenInset, Math.max(0, section.thickness - 0.01)),
    })
    for (const x of [0, frame.width]) {
      const end = facadePoint(frame, x)
      const wall = walls.find(({ a, b }) => distance(a, end) < 1e-6 || distance(b, end) < 1e-6)
      if (!wall) continue
      const bands = new Map<number, { bottom: number; top: number }[]>()
      for (const piece of pieces.toSorted((a, b) => a.y - b.y)) {
        if (piece.finish !== 'panel' && piece.finish !== 'display') continue
        if (Math.abs((x === 0 ? piece.x : piece.x + piece.w) - x) >= 1e-6) continue
        const top = Math.min(piece.y + piece.h, space.height)
        if (top - piece.y < 0.001) continue
        const depth = section.thickness + piece.front
        const runs = bands.get(depth) ?? []
        const previous = runs.at(-1)
        if (previous && piece.y <= previous.top + 1e-6) previous.top = Math.max(previous.top, top)
        else runs.push({ bottom: piece.y, top })
        bands.set(depth, runs)
      }
      for (const [depth, runs] of bands) {
        const footprint = wallReturnFootprint(
          end,
          frame.outward,
          wall.outward,
          depth,
          space.boundary,
        )
        if (!footprint) continue
        for (const { bottom, top } of runs) {
          const mesh = new THREE.Mesh(prism(footprint, bottom, top - bottom), panelMaterial(si))
          mesh.userData['facadeFinish'] = 'panel'
          mesh.userData['facadeWallReturn'] = true
          mesh.receiveShadow = true
          root.add(mesh)
        }
      }
    }
  }
}

export function buildFacade3d(
  space: Space,
  siStyle: SiStyle,
  market: Market,
  shop: ShopType = space.shopType ?? 'side_hall',
): THREE.Group | null {
  const config = space.facade
  const result = config && reviewFacadeConfig(space, config, siStyle, market)
  if (!config || !result) return null
  const outside = !('kind' in config) || config.kind !== 'island_hanging'
  const root = new THREE.Group()
  root.add(...result.sections.map((section) => buildSection(section, siStyle, market)))
  if (outside) addWallReturns(root, result.sections, space, shop, siStyle)
  if ('kind' in config && config.kind === 'corner')
    addCornerReturns(root, result.sections, space.boundary, siStyle)
  return root
}
