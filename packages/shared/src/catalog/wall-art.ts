import type { Asset } from '../schemas/asset.ts'
import type { LayoutItem } from '../schemas/layout.ts'
import { nearestQuarter, turnPoint } from '../geometry/obb.ts'
import type { Point } from '../geometry/types.ts'
import { roundM } from '../units.ts'

/** 用户确认的标准灯箱：独立于旧灯箱型号，宽高可分别调整。 */
export const WALL_ART_ID = 'asset-90000003'
export const LEGACY_WALL_ART_DEPTH = 0.001
export const WALL_ART_DEPTH = 0.08

export const isWallArt = (item: { assetId?: string | null }) => item.assetId === WALL_ART_ID

export function isDisplayPanel(
  item: Pick<LayoutItem, 'function' | 'name'> & { assetId?: string | null },
) {
  return (
    isWallArt(item) ||
    (item.function === 'screen' && item.name.includes('广告机')) ||
    (item.function === 'signage' && item.name.includes('灯箱'))
  )
}

export function wallArtAsset(): Asset {
  return {
    id: WALL_ART_ID,
    name: '灯箱',
    standardName: '灯箱',
    variant: '标准1700×980，可调尺寸',
    materialCategory: '灯箱',
    siFamily: '通用',
    category: '信息化物料',
    function: 'signage',
    installation: 'embedded',
    footprint: { w: 1.7, d: WALL_ART_DEPTH, h: 0.98 },
    footprintSource: 'source',
    extent: null,
    front: '+Z',
    staffSide: null,
    facingConfidence: 'high',
    placeable: true,
    retired: false,
    judgment: '标准灯箱，宽高可独立调整',
    glb: null,
    whiteGlb: null,
    finishGlb: null,
    market: null,
    otherMarketGlb: null,
    preview: null,
    productImage: null,
    productImageMatch: null,
    planSymbol: null,
  }
}

/** 取回画片自身的宽、高、厚度，避免90°旋转后把厚度当成宽度。 */
export function wallArtSize(item: Pick<LayoutItem, 'w' | 'd' | 'h' | 'rotation'>) {
  const q = nearestQuarter(item.rotation)
  const swap = q === 90 || q === 270
  return { w: swap ? item.d : item.w, d: swap ? item.w : item.d, h: item.h }
}

const dimension = (value: number) => roundM(Math.max(0.001, Math.min(50, value)))

/** 数值修改固定上边沿中点；三维角点拖动传入以对角定位的新位置。 */
export function resizeWallArt(
  item: LayoutItem,
  width: number,
  height: number,
  at?: { cx: number; cz: number; elevation: number },
): LayoutItem {
  if (!isWallArt(item) || !Number.isFinite(width) || !Number.isFinite(height)) return item
  const q = nearestQuarter(item.rotation)
  const swap = q === 90 || q === 270
  const { d } = wallArtSize(item)
  const h = dimension(height)
  const top = roundM((item.elevation ?? 0) + item.h)
  const elevation = at?.elevation ?? roundM(top - h)
  if (elevation < 0 || elevation > 20) return item
  const next = {
    ...item,
    cx: at?.cx ?? item.cx,
    cz: at?.cz ?? item.cz,
    w: swap ? d : dimension(width),
    d: swap ? dimension(width) : d,
    h,
    elevation,
  }
  delete next.scale
  return next
}

/** 平面端点拖动：围绕上边沿中点对称改变宽度。 */
export function wallArtFromEnd(item: LayoutItem, end: -1 | 1, pointer: Point) {
  const [ux, uz] = turnPoint(1, 0, item.rotation)
  const w = dimension(2 * ((pointer[0] - item.cx) * ux + (pointer[1] - item.cz) * uz) * end)
  return { w, h: item.h, cx: item.cx, cz: item.cz }
}

/** 三维角点拖动：沿灯箱自身的宽度和高度轴分别缩放，固定对角。 */
export function wallArtFromCorner(
  item: LayoutItem,
  corner: { x: -1 | 1; y: -1 | 1 },
  pointer: { plan: Point; y: number },
) {
  const width = wallArtSize(item).w
  const [ux, uz] = turnPoint(1, 0, item.rotation)
  const across = (pointer.plan[0] - item.cx) * ux + (pointer.plan[1] - item.cz) * uz
  const w = dimension(width / 2 + corner.x * across)
  const shift = (corner.x * (w - width)) / 2
  const bottom = item.elevation ?? 0
  const top = bottom + item.h
  const h = corner.y > 0 ? dimension(pointer.y - bottom) : Math.min(top, dimension(top - pointer.y))
  return {
    w,
    h,
    cx: item.cx + shift * ux,
    cz: item.cz + shift * uz,
    elevation: corner.y > 0 ? bottom : roundM(top - h),
  }
}
