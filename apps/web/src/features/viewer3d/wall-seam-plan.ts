import {
  advertisingScreenName,
  facadeWallSpace,
  fixtureOutline,
  fixtureOutlineFaces,
  isAccessoryCabinet,
  isDisplayPanel,
  itemElevation,
  LEGACY_PORTRAIT_SCREENS,
  obbCorners,
  ON_WALL_M,
  placedBox,
  SIGNAGE_OPTIONS,
  wallSegments,
} from '@store/shared'
import type { Layout, LayoutItem, Point, ShopType, SiStyle, Space } from '@store/shared'
import { divideWall } from './wall-seam-rules.ts'
import type { Panel, Seam } from './wall-seam-rules.ts'

export interface SeamInput {
  space: Space
  shop: ShopType
  si: SiStyle
  layout: Layout
  facade: boolean
}
interface Face {
  a: Point
  tangent: Point
  normal: Point
  length: number
  height: number
  boundary: boolean
  label: string
}
export type DividedFace = Face & { cuts: Seam[]; review: boolean }
function facesOf({ space, shop, layout, facade }: SeamInput) {
  const source = facade && space.facade ? facadeWallSpace(space, shop) : space
  const faces: Face[] = []
  for (const { a, b, outward } of wallSegments(source, shop)) {
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz)
    faces.push({
      a,
      tangent: [dx / length, dz / length],
      normal: [-outward[0], -outward[1]],
      length,
      height: space.height,
      boundary: true,
      label: '原墙 ' + (faces.length + 1),
    })
  }
  layout.fixtures?.forEach((fixture, i) => {
    if (fixture.finish === 'matte_white_gypsum') return
    for (const { a, tangent, outward, length, index } of fixtureOutlineFaces(
      fixtureOutline(fixture),
    )) {
      faces.push({
        a,
        tangent,
        normal: outward,
        length,
        height: fixture.h,
        boundary: false,
        label: '基层 ' + (i + 1) + ' 边 ' + (index + 1),
      })
    }
  })
  return faces
}

function panelKind(item: LayoutItem): Panel['kind'] | undefined {
  if (item.facadeMount) return
  if (isAccessoryCabinet(item)) return 'cabinet'
  if (item.mount !== 'wall' && item.mount !== 'embedded') return
  const id = item.assetId ?? ''
  const name = SIGNAGE_OPTIONS[id]?.domestic ?? item.name
  if (/[徕莱]卡/.test(name) || id === 'asset-36929204') return 'leica'
  if (isDisplayPanel(item) || advertisingScreenName(id) || LEGACY_PORTRAIT_SCREENS.has(id))
    return 'display'
  if (
    item.function === 'signage' &&
    !item.logoText &&
    /Insta360|影石|ANTIGRAVITY|形象墙/i.test(name)
  )
    return 'brand'
  return undefined
}

function match(item: LayoutItem, kind: Panel['kind'], faces: Face[]) {
  const box = placedBox(item)
  const corners = obbCorners(box)
  const bottom = itemElevation(item),
    top = bottom + item.h
  const result = new Map<Face, Panel>()
  for (const face of faces) {
    if (bottom >= face.height) continue
    const {
      a,
      tangent: [tx, tz],
      normal: [nx, nz],
    } = face
    let start = Infinity,
      end = -Infinity,
      near = Infinity,
      far = -Infinity
    for (const [x, z] of corners) {
      const u = (x - a[0]) * tx + (z - a[1]) * tz
      const v = (x - a[0]) * nx + (z - a[1]) * nz
      start = Math.min(start, u)
      end = Math.max(end, u)
      near = Math.min(near, v)
      far = Math.max(far, v)
    }
    // A narrow end or a rotated box merely grazing the wall is not a mounting surface.
    if (
      Math.abs(end - start - Math.max(item.w, item.d)) > 0.002 ||
      end <= 0.001 ||
      start >= face.length - 0.001
    )
      continue
    if (kind === 'cabinet') {
      if (near > ON_WALL_M || far < -ON_WALL_M) continue
    } else {
      if (Math.abs(item.mount === 'embedded' ? far : near) > ON_WALL_M) continue
      if (start < -ON_WALL_M || end > face.length + ON_WALL_M) continue
    }
    result.set(face, {
      kind,
      start: Math.max(0, start),
      end: Math.min(face.length, end),
      bottom,
      top,
    })
  }
  return result
}

/** Retain unchanged placements and divisions. Model drags never remesh a wall or a panel. */
export class SeamPlanner {
  private input: SeamInput | undefined
  private faces: Face[] = []
  private matches = new WeakMap<LayoutItem, Map<Face, Panel>>()
  private cache = new Map<Face, { panels: Panel[]; face: DividedFace }>()
  private previous: DividedFace[] = []
  plan(input: SeamInput, recheck = false) {
    const last = this.input
    if (
      recheck ||
      !last ||
      last.space !== input.space ||
      last.shop !== input.shop ||
      last.si !== input.si ||
      last.facade !== input.facade ||
      last.layout.fixtures !== input.layout.fixtures
    ) {
      this.faces = facesOf(input)
      this.matches = new WeakMap()
      this.cache.clear()
    } else if (last.layout.items === input.layout.items) return this.previous
    this.input = input
    const panels = new Map<Face, Panel[]>()
    for (const item of input.layout.items) {
      let hits = this.matches.get(item)
      if (!hits) {
        const kind = panelKind(item)
        if (!kind) continue
        hits = match(item, kind, this.faces)
        this.matches.set(item, hits)
      }
      for (const [face, panel] of hits) {
        const list = panels.get(face)
        if (list) list.push(panel)
        else panels.set(face, [panel])
      }
    }
    let changed = this.previous.length !== this.faces.length
    const next = this.faces.map((face) => {
      const list = panels.get(face) ?? []
      const prior = this.cache.get(face)
      if (
        prior &&
        prior.panels.length === list.length &&
        list.every((p, i) => p === prior.panels[i])
      )
        return prior.face
      changed = true
      const divided = { ...face, ...divideWall(input.si, face.length, face.height, list) }
      this.cache.set(face, { panels: list, face: divided })
      return divided
    })
    if (changed) this.previous = next
    return this.previous
  }
}
