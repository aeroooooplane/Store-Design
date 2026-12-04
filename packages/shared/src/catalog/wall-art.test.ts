import { expect, it } from 'vitest'
import { deliveryLegend } from '../delivery/index.ts'
import { assetFitProblem, LayoutSchema } from '../schemas/layout.ts'
import type { LayoutItem } from '../schemas/layout.ts'
import {
  wallArtAsset,
  resizeWallArt,
  wallArtSize,
  wallArtFromEnd,
  wallArtFromCorner,
} from './wall-art.ts'

const art = wallArtAsset()
const item: LayoutItem = {
  id: 'signage-1',
  assetId: art.id,
  lightboxRatioLocked: false,
  function: 'signage',
  name: art.name,
  cx: 3,
  cz: 0,
  w: 1.5,
  d: 0.001,
  h: 0.85,
  rotation: 0,
  mount: 'wall',
  elevation: 1,
  placeholder: false,
  locked: false,
}

it('独立宽高精确到毫米，固定厚度，布局序列化后仍通过资产尺寸校验', () => {
  const next = resizeWallArt(item, 1.777, 1.234)
  expect(wallArtSize(next)).toEqual({ w: 1.777, d: 0.001, h: 1.234 })
  expect(next.scale).toBeUndefined()
  expect(next.cx).toBe(item.cx)
  expect(next.cz).toBe(item.cz)
  expect(next.elevation! + next.h).toBeCloseTo(item.elevation! + item.h, 8)
  const loaded = LayoutSchema.parse(JSON.parse(JSON.stringify({ schemaVersion: 3, items: [next] })))
    .items[0]!
  expect(assetFitProblem(loaded, art)).toBeNull()
  expect(assetFitProblem({ ...loaded, d: 0.2 }, art)).toBe('size')
  expect(assetFitProblem({ ...loaded, mount: 'floor' }, art)).toBe('size')
  expect(assetFitProblem({ ...loaded, scale: 2 }, art)).toBe('size')
  expect(assetFitProblem({ ...loaded, assetId: 'asset-8' }, { ...art, id: 'asset-8' })).toBe('size')
})

it('平面端点固定中点，三维右下角拖动固定左上角', () => {
  const turned = resizeWallArt({ ...item, rotation: 90, w: item.d, d: item.w }, 2, 0.9)
  expect(turned).toMatchObject({ w: 0.001, d: 2, h: 0.9 })
  expect(wallArtFromEnd(turned, 1, [3, 2])).toMatchObject({ w: 4, h: 0.9, cx: 3, cz: 0 })
  expect(wallArtFromCorner(item, { x: 1, y: -1 }, { plan: [4.25, 0.0005], y: 0.6 })).toMatchObject({
    w: 2,
    h: 1.25,
    cx: 3.25,
    cz: 0,
    elevation: 0.6,
  })
})

it('PDF图例使用实例尺寸；相同尺寸跨旋转合并，不同尺寸分别编号', () => {
  const a = resizeWallArt(item, 1.777, 1.234)
  const b = resizeWallArt({ ...item, id: 'b', rotation: 90, w: item.d, d: item.w }, 1.777, 1.234)
  const legend = deliveryLegend([a, b, { ...item, id: 'standard' }], new Map([[art.id, art]]))
  expect(legend.entries).toHaveLength(2)
  expect(legend.entries.find((entry) => entry.size.w === 1.777)).toMatchObject({
    size: { w: 1.777, d: 0.001, h: 1.234 },
    count: 2,
  })
  expect(legend.numbers[a.id]).toBe(legend.numbers.b)
  expect(legend.numbers.standard).not.toBe(legend.numbers.b)
})

it('旧灯箱和LOGO的图例及真实模型尺寸契约保持原行为', () => {
  const oldLightbox = { ...art, id: 'asset-8', footprint: { w: 2, d: 0.1, h: 1 } }
  const oldLogo = { ...art, id: 'asset-90000001', footprint: { w: 1.4, d: 0.05, h: 0.3 } }
  const lightbox = {
    ...item,
    assetId: oldLightbox.id,
    ...oldLightbox.footprint,
    id: 'old-lightbox',
  }
  const logo = { ...item, assetId: oldLogo.id, w: 2.8, d: 0.1, h: 0.6, scale: 2, id: 'old-logo' }
  expect(assetFitProblem(lightbox, oldLightbox)).toBeNull()
  expect(assetFitProblem(logo, oldLogo)).toBeNull()
  const legend = deliveryLegend(
    [lightbox, logo],
    new Map([
      [oldLightbox.id, oldLightbox],
      [oldLogo.id, oldLogo],
    ]),
  )
  expect(legend.entries.find((entry) => entry.assetId === oldLightbox.id)?.size).toEqual(
    oldLightbox.footprint,
  )
  expect(legend.entries.find((entry) => entry.assetId === oldLogo.id)?.size).toEqual(
    oldLogo.footprint,
  )
})

it.each([0, 35, 90, 180, 270])('旋转%s度时四角各自固定对角，并沿灯箱平面移动', (rotation) => {
  const [ux, uz] = [Math.cos((rotation * Math.PI) / 180), Math.sin((rotation * Math.PI) / 180)]
  const swap = rotation === 90 || rotation === 270
  const rotated = { ...item, rotation, w: swap ? item.d : item.w, d: swap ? item.w : item.d }
  for (const x of [-1, 1] as const) {
    for (const y of [-1, 1] as const) {
      const plan: [number, number] = [item.cx + ux * x, item.cz + uz * x]
      const drag = wallArtFromCorner(rotated, { x, y }, { plan, y: y > 0 ? 2.2 : -1 })
      const next = resizeWallArt(rotated, drag.w, drag.h, drag)
      const size = wallArtSize(next)
      expect(size.w).toBe(1.75)
      expect(next.cx - (x * ux * size.w) / 2).toBeCloseTo(item.cx - (x * ux * item.w) / 2, 8)
      expect(next.cz - (x * uz * size.w) / 2).toBeCloseTo(item.cz - (x * uz * item.w) / 2, 8)
      expect(next.elevation).toBe(y > 0 ? 1 : 0)
      expect(next.elevation! + next.h).toBeCloseTo(y > 0 ? 2.2 : 1.85, 8)
    }
  }
})
it('数值尺寸不能穿地或生成非法离地高度，不改变原基点', () => {
  expect(resizeWallArt(item, 2, 2)).toBe(item)
  const exactFloor = { ...item, h: 1.136, elevation: 0.564 }
  expect(resizeWallArt(exactFloor, 1.136, 1.7)).toMatchObject({ h: 1.7, elevation: 0 })
  const belowFloor = { ...exactFloor, elevation: 0.563 }
  expect(resizeWallArt(belowFloor, 1.136, 1.7)).toBe(belowFloor)
  expect(resizeWallArt({ ...item, elevation: 20, h: 2 }, 2, 1).elevation).toBe(20)
})

it.each([-1, 1] as const)('默认锁定后拖动上下角保持比例和对角（横向 %s）', (x) => {
  const { lightboxRatioLocked: _, ...legacy } = item
  expect(_).toBe(false)
  for (const y of [-1, 1] as const) {
    const drag = wallArtFromCorner(
      legacy,
      { x, y },
      { plan: [legacy.cx + x * 3.5, 0], y: y > 0 ? 2.2 : -1 },
    )
    expect(drag.w).toBeGreaterThan(legacy.w)
    expect(Math.abs(drag.w - (drag.h * legacy.w) / legacy.h)).toBeLessThan(0.002)
    expect(drag.cx - (x * drag.w) / 2).toBeCloseTo(legacy.cx - (x * legacy.w) / 2, 8)
    expect(y > 0 ? drag.elevation : drag.elevation + drag.h).toBeCloseTo(y > 0 ? 1 : 1.85, 8)
  }
})
