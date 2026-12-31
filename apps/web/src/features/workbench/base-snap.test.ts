import { describe, expect, it } from 'vitest'
import {
  fixtureSolids,
  LayoutSchema,
  rectangleSpace,
  turnPoint,
  validateLayout,
} from '@store/shared'
import { makeAsset } from '../../test-utils/factories.ts'
import { catalogItem, editorReducer, initialEditorState, placeCatalogItem } from './editor-state.ts'
import { magnetSnap } from './snap.ts'

const room = rectangleSpace(16, 16, 4)
const base = { id: 'base', kind: 'hollow_partition' as const, cx: 8, cz: 6, w: 12, d: 0.2, h: 3.6 }
const cabinet = makeAsset({
  id: 'asset-15903179',
  name: '3.6米配件柜',
  function: 'accessory_cabinet',
  siFamily: 'SI2.0',
  footprint: { w: 3.6, d: 0.45, h: 2.4 },
})
const layout = LayoutSchema.parse({ schemaVersion: 3, items: [], fixtures: [base] })
const item = catalogItem(layout, cabinet, 8, 9)

describe('墙面基层与落地道具的吸附', () => {
  it.each([
    cabinet,
    makeAsset({ function: 'storage', footprint: { w: 1.8, d: 0.5, h: 0.9 } }),
    makeAsset(),
  ])('$name 放置、拖动都贴基层，避开上方挂件的投影', (asset) => {
    const hung = {
      ...item,
      id: 'screen',
      function: 'screen' as const,
      assetId: 'asset-11479197',
      mount: 'wall' as const,
      cx: 8,
      cz: 6.125,
      w: 1.69,
      d: 0.05,
      h: 0.958,
      elevation: 2.55,
    }
    const current = { ...layout, items: [hung] }
    const prop = catalogItem(current, asset, 8, 9)
    const contact = 6.1 + prop.d / 2
    const z = contact + 0.06
    const place = (snap: boolean) =>
      placeCatalogItem(prop, current, room, { point: [8, z], snap }, asset)
    const state = initialEditorState({ ...current, items: [prop, hung] })
    const move = (snap: boolean) =>
      editorReducer(state, {
        type: 'move',
        id: prop.id,
        cx: 8,
        cz: z,
        snapTo: snap ? room : null,
        asset,
        dragBoundary: room.boundary,
      }).layout.items[0]!
    for (const apply of [place, move]) {
      expect(apply(true)?.cz).toBeCloseTo(contact)
      expect(apply(false)?.cz).not.toBeCloseTo(contact)
    }
  })
  it('原墙前的标识不抢贴墙轴，另一轴仍可靠相邻柜体对齐', () => {
    const logo = { id: 'logo', cx: 8, cz: 0.025, w: 1, d: 0.05 }
    const other = { id: 'other', cx: 10.3, cz: 0.225, w: 1, d: 0.45 }
    expect(magnetSnap(item, 8.04, 0.285, [logo, other], room)).toMatchObject({ cx: 8, cz: 0.225 })
  })
  it.each([1, -1])('平行旋转矩形基层的两面都能贴齐，超出 100 毫米不吸附 %i', (dir) => {
    const rotation = 30
    const target = { ...base, rotation }
    function snap(gap: number) {
      const [x, z] = turnPoint(0, dir * (0.325 + gap), rotation)
      return magnetSnap({ ...item, rotation }, 8 + x, 6 + z, [], room, [target])
    }
    const [dx, dz] = turnPoint(0, dir * 0.325, rotation)
    const hit = snap(0.06)
    expect(hit.snappedX && hit.snappedZ).toBe(true)
    expect(Math.abs(hit.cx - (8 + dx))).toBeLessThanOrEqual(0.0005 + 1e-9)
    expect(Math.abs(hit.cz - (6 + dz))).toBeLessThanOrEqual(0.0005 + 1e-9)
    expect(snap(0.101).snappedZ).toBe(false)
  })
  it('手绘基层轻微偏斜时大桌最近角靠边且不穿墙', () => {
    const f = {
      ...base,
      outline: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.45],
      ] as [number, number][],
    }
    const table = { ...item, function: 'island_table' as const }
    const result = magnetSnap(table, 8, 6.38, [], room, [f])
    expect(result.cz).toBeCloseTo(6.322, 3)
    expect(
      validateLayout(room, {
        ...layout,
        fixtures: [f],
        items: [{ ...table, cx: result.cx, cz: result.cz }],
      }).some((issue) => issue.code === 'fixture_overlaps_item'),
    ).toBe(false)
  })
})

describe('配件柜正面与墙面基层齐平', () => {
  it('3.6 米柜首次放置和拖动都嵌入，放开后重载仍开槽，Alt 不吸附', () => {
    const f = { ...base, d: 0.6 }
    const l = { ...layout, fixtures: [f] }
    const place = placeCatalogItem(item, l, room, { point: [8, 6.58] }, cabinet)!
    expect(place.cz).toBe(6.075)
    expect(place.mount ?? 'floor').toBe('floor')
    const loaded = LayoutSchema.parse({ ...l, items: [place] })
    expect(fixtureSolids(f, loaded.items).some((s) => s.bottom === 2.4)).toBe(true)
    const state = initialEditorState({ ...l, items: [item] })
    for (const cz of [6.58, 6.3, 6.12, 6.02]) {
      const move = {
        type: 'move' as const,
        id: item.id,
        cx: 8,
        cz,
        snapTo: room,
        asset: cabinet,
        dragBoundary: room.boundary,
      }
      expect(editorReducer(state, move).layout.items[0]?.cz).toBe(6.075)
      expect(editorReducer(state, { ...move, snapTo: null }).layout.items[0]?.cz).toBeCloseTo(cz)
    }
    expect(placeCatalogItem(item, l, room, { point: [8, 6.58], snap: false }, cabinet)?.cz).toBe(
      6.58,
    )
  })
  it('侧向原模、反面、旋转基层按真实正面吸附', () => {
    const f = { ...base, d: 0.6 }
    const side = { ...item, function: 'side_cabinet' as const, w: 0.5, d: 1.8 }
    expect(magnetSnap(side, 8.37, 6, [], room, [{ ...base, w: 0.6, d: 5 }], '+X').cx).toBe(8.05)
    expect(magnetSnap({ ...item, rotation: 180 }, 8, 5.8, [], room, [f], '+Z').cz).toBe(5.925)
    const [dx, dz] = turnPoint(0, 0.075, 30)
    const hit = magnetSnap(
      { ...item, rotation: 30 },
      8,
      6,
      [],
      room,
      [{ ...f, rotation: 30 }],
      '+Z',
    )
    expect(hit.cx).toBeCloseTo(8 + dx, 2)
    expect(hit.cz).toBeCloseTo(6 + dz, 2)
  })
  it('深度、宽度或高度不足时不强行嵌入，普通柜不切墙', () => {
    for (const f of [
      { ...base, d: 0.6, w: 3.4 },
      { ...base, d: 0.6, h: 2.1 },
      { ...base, d: 0.4 },
    ]) {
      const face = 6 + f.d / 2
      expect(magnetSnap(item, 8, face + 0.28, [], room, [f], '+Z').cz).toBeCloseTo(face + 0.225)
    }
    expect(
      magnetSnap({ ...item, function: 'storage' }, 8, 6.58, [], room, [{ ...base, d: 0.6 }], '+Z')
        .cz,
    ).toBe(6.525)
  })
  it('基层分段时保留连续安装面，接近端部可对齐但不穿过凹口', () => {
    const f = {
      ...base,
      w: 4,
      d: 0.6,
      outline: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [0, 0.5],
        [-0.5, 0.5],
      ] as [number, number][],
    }
    expect(magnetSnap(item, 8, 6.58, [], room, [f], '+Z').cz).toBe(6.075)
    expect(magnetSnap(item, 8.25, 6.58, [], room, [{ ...base, w: 4, d: 0.6 }], '+Z')).toMatchObject(
      { cx: 8.2, cz: 6.075 },
    )
    const notched = {
      ...f,
      outline: [
        [-0.5, -0.5],
        [-0.1, -0.5],
        [-0.1, 0.25],
        [0.1, 0.25],
        [0.1, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ] as [number, number][],
    }
    expect(magnetSnap(item, 8, 6.58, [], room, [notched], '+Z').cz).toBe(6.525)
  })
})

it('内嵌时沿基层并排贴邻柜，仍保持柜面齐平', () => {
  const other = { ...item, id: 'next', cx: 11.6, cz: 6.075 }
  expect(magnetSnap(item, 7.95, 6.55, [other], room, [{ ...base, d: 0.6 }], '+Z')).toMatchObject({
    cx: 8,
    cz: 6.075,
  })
})
