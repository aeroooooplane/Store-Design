import type { SiStyle } from '@store/shared'

const SEATING_ORDER: Record<SiStyle, readonly string[]> = {
  'SI1.0': ['asset-90000002', 'asset-569180', 'asset-90000616'],
  'SI2.0': ['asset-90000005', 'asset-15903874', 'asset-90000617'],
}

export function seatingOrder(id: string, si: SiStyle): number {
  const index = SEATING_ORDER[si].indexOf(id)
  return index < 0 ? Number.MAX_SAFE_INTEGER : index
}

/** 实际GLB渲染，透明底沿用模型卡片底色；灰色仅作用于SI1缩略图。 */
export const SEATING_THUMBNAILS = import.meta.glob<string>('./seating-thumbnails/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})
