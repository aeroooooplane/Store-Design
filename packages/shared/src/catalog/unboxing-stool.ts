import type { Asset } from '../schemas/asset.ts'

const sources = {
  'asset-90000616': 'asset-1788391',
  'asset-90000617': 'asset-16469753',
} as const

export function unboxingStoolSource(id?: string | null) {
  if (id === 'asset-90000616' || id === 'asset-90000617') return sources[id]
  return undefined
}

/** 开箱坐凳直接从同款桌的缓存网格拆出，单独编号、落地、计数和校验。 */
export function unboxingStools(): Asset[] {
  return Object.keys(sources).map((id): Asset => {
    const first = id === 'asset-90000616'
    return {
      id,
      name: '开箱坐凳',
      standardName: '开箱坐凳',
      variant: '单张',
      materialCategory: '软装物料',
      siFamily: first ? 'SI1.0' : 'SI2.0',
      category: '软装道具',
      function: 'seating',
      installation: 'floor',
      footprint: first ? { w: 0.44, d: 0.438, h: 0.8 } : { w: 0.456, d: 0.46, h: 0.817 },
      footprintSource: 'glb',
      extent: null,
      front: 'any',
      staffSide: null,
      facingConfidence: null,
      placeable: true,
      retired: false,
      judgment: '由本系列普通开箱桌拆分',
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
  })
}
