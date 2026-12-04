import { describe, it, expect } from 'vitest'
import {
  LIGHTBOX_PRODUCTS,
  LayoutSchema,
  LightboxProductSchema,
  lightboxOrientation,
  rectangleSpace,
  wallArtAsset,
  wallArtSize,
} from '@store/shared'
import { catalogItem, editorReducer, initialEditorState } from '../editor-state.ts'
import { lightboxKey, lightboxPixels, lightboxRecipe } from './recipe.ts'
import { assetUrls } from './assets.ts'
import { overseasAssetUrls } from './overseas-assets.ts'
const layout = () => LayoutSchema.parse({ schemaVersion: 3, items: [], planning: null })
const image = {
  fileId: '00000000-0000-4000-8000-000000000001',
  width: 100,
  height: 100,
  name: '自定义',
  fit: 'contain' as const,
}
it('国内外新建灯箱默认Luna，旧方案保留原画面', () => {
  const asset = wallArtAsset(),
    fresh = catalogItem(layout(), asset, 2, 2)
  expect(fresh.lightboxProduct).toBe('luna')
  expect(wallArtSize(fresh)).toMatchObject({ w: 1.7, h: 0.98 })
  expect(catalogItem(layout(), asset, 2, 2, 'overseas').lightboxProduct).toBe('luna')
  const { lightboxProduct: _, ...old } = fresh
  expect(_).toBe('luna')
  expect(
    LayoutSchema.parse({ ...layout(), items: [old] }).items[0]?.lightboxProduct,
  ).toBeUndefined()
  expect(LightboxProductSchema.safeParse('x5').success).toBe(false)
})
it('产品切换独立、可撤回重做并保留上传恢复语义', () => {
  const a = catalogItem(layout(), wallArtAsset(), 2, 2),
    b = { ...a, id: 'other', cx: 4 }
  const before = initialEditorState({ ...layout(), items: [a, b] })
  const changed = editorReducer(before, { type: 'setLightboxProduct', id: a.id, product: 'x6' })
  expect(changed.layout.items[0]?.lightboxProduct).toBe('x6')
  expect(changed.layout.items[1]).toBe(b)
  const uploaded = editorReducer(changed, { type: 'setArtwork', id: a.id, artwork: image })
  expect(uploaded.layout.items[0]).toMatchObject({ artwork: image, lightboxProduct: 'x6' })
  const restored = editorReducer(uploaded, { type: 'setArtwork', id: a.id, artwork: null })
  expect(restored.layout.items[0]).toMatchObject({ artwork: null, lightboxProduct: 'x6' })
  const reset = editorReducer(uploaded, { type: 'setLightboxProduct', id: a.id, product: 'ap3' })
  expect(reset.layout.items[0]).toMatchObject({ artwork: null, lightboxProduct: 'ap3' })
  expect(editorReducer(reset, { type: 'undo' }).layout).toEqual(uploaded.layout)
  expect(editorReducer(editorReducer(reset, { type: 'undo' }), { type: 'redo' }).layout).toEqual(
    reset.layout,
  )
  expect(LayoutSchema.parse(JSON.parse(JSON.stringify(reset.layout)))).toEqual(reset.layout)
})
it('旋转后的宽高修改仍按画面尺寸判断，保存产品选择', () => {
  const a = {
    ...catalogItem(layout(), wallArtAsset(), 2, 2),
    rotation: 90,
    w: 0.08,
    d: 1.7,
    mount: 'wall' as const,
    elevation: 1.42,
  }
  const state = initialEditorState({ ...layout(), items: [a] })
  const changed = editorReducer(state, {
    type: 'resizeWallArt',
    id: a.id,
    width: 0.98,
    height: 1.7,
    space: rectangleSpace(8, 6, 3.2),
  })
  const result = changed.layout.items[0]!
  expect(wallArtSize(result)).toMatchObject({ w: 0.98, h: 1.7 })
  expect(result.lightboxProduct).toBe('luna')
  expect(lightboxOrientation(0.98, 1.7)).toBe('portrait')
})
it('锁定及非灯箱不接受产品更改', () => {
  const item = { ...catalogItem(layout(), wallArtAsset(), 2, 2), locked: true }
  const state = initialEditorState({ ...layout(), items: [item] })
  expect(editorReducer(state, { type: 'setLightboxProduct', id: item.id, product: 'x6' })).toBe(
    state,
  )
  expect(editorReducer(state, { type: 'setLightboxProduct', id: 'missing', product: 'ag' })).toBe(
    state,
  )
})
describe.each(['domestic', 'overseas'] as const)('%s市场', (market) => {
  describe.each(LIGHTBOX_PRODUCTS)('%s排版', (product) => {
    it.each([
      [1700, 980],
      [980, 1700],
      [1000, 1000],
      [100, 5000],
      [5000, 100],
    ])('按%s×%s保持分区顺序、完整品牌区域及有界像素', (w, h) => {
      const layers = lightboxRecipe(product, w, h, market),
        hero = layers[0]!
      const luna = product === 'luna'
      if (w >= h) expect(hero.box[0] === 0).toBe(luna)
      else expect(hero.box[1] === 0).toBe(luna)
      for (const layer of layers) {
        expect(
          (market === 'domestic' ? assetUrls : overseasAssetUrls)[product][layer.role],
        ).toBeTruthy()
        const [x, y, lw, lh] = layer.box
        expect([x, y, lw, lh].every(Number.isFinite)).toBe(true)
        expect(x).toBeGreaterThanOrEqual(-1e-8)
        expect(y).toBeGreaterThanOrEqual(-1e-8)
        expect(lw).toBeGreaterThan(0)
        expect(lh).toBeGreaterThan(0)
        expect(x + lw).toBeLessThanOrEqual(w + 1e-8)
        expect(y + lh).toBeLessThanOrEqual(h + 1e-8)
      }
      const p = lightboxPixels(w, h)
      expect(Math.max(p.width, p.height)).toBe(1024)
    })
  })
})
it('AP3英文仅品牌与产品，市场缓存键隔离', () => {
  expect(lightboxRecipe('ap3', 1700, 980, 'overseas').map((l) => l.role)).toEqual([
    'hero',
    'logo',
    'product',
  ])
  expect(lightboxKey('x6', 1700, 980, 'overseas')).not.toBe(
    lightboxKey('x6', 1700, 980, 'domestic'),
  )
})
it('正方形与极接近正方形的物理方向不会被像素舍入混淆', () => {
  expect(lightboxOrientation(50, 50)).toBe('landscape')
  expect(lightboxOrientation(49.999, 50)).toBe('portrait')
  expect(lightboxPixels(50, 49.999)).toEqual(lightboxPixels(49.999, 50))
  expect(lightboxKey('x6', 50, 49.999)).not.toBe(lightboxKey('x6', 49.999, 50))
  expect(() => lightboxPixels(0, 1)).toThrow()
  expect(() => lightboxPixels(NaN, 1)).toThrow()
})
