import { describe, expect, it } from 'vitest'
import { LayoutSchema, rectangleSpace, turnPoint, validateLayout } from '@store/shared'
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
