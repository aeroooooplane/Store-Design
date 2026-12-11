import { expect, it } from 'vitest'
import {
  LayoutSchema,
  rectangleSpace,
  wallFaces,
  mountedWall,
  modelWithinBoundary,
  snapRotation,
  boundaryFlushSnap,
  obbCorners,
  placedBox,
  wallLines,
} from '@store/shared'
import type { Layout, LayoutItem, Space } from '@store/shared'
import { makeAsset } from '../../test-utils/factories.ts'
import { magnetSnap } from './snap.ts'
import { floorPlacementProblem } from './plan-editor/floor-placement.ts'
import { catalogItem, placeCatalogItem, editorReducer, initialEditorState } from './editor-state.ts'

const base = rectangleSpace(6, 4, 3)
const open: Space = {
  ...base,
  entrances: [],
  openEdges: base.boundary.map((a, i) => ({ a, b: base.boundary[(i + 1) % 4]! })),
}
const prop = { id: 'a', w: 1, d: 0.5, rotation: 0 }
const empty: Layout = { schemaVersion: 3, items: [], planning: null }

it('红线两侧靠边、直角和局部开口均可对齐，延长线不吸附', () => {
  expect(magnetSnap(prop, 0.55, 0.3, [], open)).toEqual({
    cx: 0.5,
    cz: 0.25,
    snappedX: true,
    snappedZ: true,
  })
  expect(magnetSnap(prop, 3, 4.3, [], open)).toMatchObject({ cz: 4.25, snappedZ: true })
  expect(magnetSnap(prop, 3, 3.7, [], open)).toMatchObject({ cz: 3.75, snappedZ: true })
  expect(magnetSnap(prop, 8, 4.3, [], open).snappedZ).toBe(false)
  const partial = {
    ...base,
    entrances: [
      { a: [2, 4] as [number, number], b: [4, 4] as [number, number], kind: 'main' as const },
    ],
  }
  expect(magnetSnap(prop, 3, 4.3, [], partial).cz).toBe(4.25)
  expect(wallFaces(open)).toEqual([])
  expect(
    wallFaces(partial).some(
      (f) =>
        f.a[1] === 4 &&
        f.b[1] === 4 &&
        Math.min(f.a[0], f.b[0]) < 3 &&
        Math.max(f.a[0], f.b[0]) > 3,
    ),
  ).toBe(false)
})
it('基层实体面优先于更近的红线；重合真实墙与红线只有一次对齐', () => {
  const fixture = {
    id: 'f',
    kind: 'hollow_partition' as const,
    cx: 3,
    cz: 0.02,
    w: 3,
    d: 0.2,
    h: 2.4,
  }
  expect(magnetSnap(prop, 3, 0.3, [], open, [fixture])).toMatchObject({ cz: 0.37, snappedZ: true })
  expect(magnetSnap(prop, 3, 0.3, [], base)).toMatchObject({ cz: 0.25, snappedZ: true })
})
it('斜向开放红线只提供几何贴边和旋转参考，包括线的外侧', () => {
  const boundary: [number, number][] = [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 6],
  ]
  const space: Space = {
    ...open,
    boundary,
    openEdges: boundary.map((a, i) => ({ a, b: boundary[(i + 1) % 4]! })),
  }
  const rotation = 161.6,
    board = { ...prop, w: 1.8, rotation }
  const reference = wallLines({ ...space, openEdges: [] }).find((w) => w.edge === 2)!
  for (const point of [
    [3, 4.65],
    [3, 5.3],
  ] as const) {
    const aligned = boundaryFlushSnap(board, point[0], point[1], space)
    expect(aligned).not.toBeNull()
    const projections = obbCorners(placedBox({ ...board, ...aligned! })).map(
      (p) =>
        (p[0] - reference.a[0]) * reference.inward[0] +
        (p[1] - reference.a[1]) * reference.inward[1],
    )
    expect(
      Math.min(Math.abs(Math.min(...projections)), Math.abs(Math.max(...projections))),
    ).toBeLessThan(0.002)
  }
  expect(snapRotation(159, { ...board, cx: 3, cz: 4.65 }, space).rotation).toBe(161.6)
  expect(snapRotation(159, { ...board, cx: 3, cz: 4.65 }, space, true)).toMatchObject({
    rotation: 159,
    kind: 'free',
  })
  expect(wallFaces(space)).toEqual([])
})
it.each(['SI1.0', 'SI2.0'] as const)(
  '%s 放置、拖动、Alt、保存重读及一米限制保持一致',
  (siFamily) => {
    const asset = makeAsset({ siFamily, footprint: { w: 1, d: 0.5, h: 0.9 }, placeable: true })
    const item = catalogItem(empty, asset, 3, 2)
    const aligned = placeCatalogItem(item, empty, open, { point: [3, 4.3] }, asset)!
    expect(aligned.cz).toBe(4.25)
    expect(placeCatalogItem(item, empty, open, { point: [3, 4.3], snap: false }, asset)!.cz).toBe(
      4.3,
    )
    let state = editorReducer(initialEditorState(empty), {
      type: 'placeFurniture',
      item: aligned,
      space: open,
      asset,
    })
    const move = (cz: number, snap = true) => ({
      type: 'move' as const,
      id: state.layout.items[0]!.id,
      cx: 3,
      cz,
      snapTo: snap ? open : null,
      dragBoundary: open.boundary,
      asset,
    })
    state = editorReducer(state, move(3.7))
    expect(state.layout.items[0]!.cz).toBe(3.75)
    state = editorReducer(state, move(3.7, false))
    expect(state.layout.items[0]!.cz).toBe(3.7)
    state = editorReducer(state, move(20, false))
    expect(modelWithinBoundary(state.layout.items[0]!, open.boundary)).toBe(true)
    expect(state.layout.items[0]!.cz + 0.25).toBeLessThanOrEqual(5.001)
    const saved = LayoutSchema.parse(JSON.parse(JSON.stringify(state.layout)))
    expect(
      editorReducer(initialEditorState(empty), { type: 'load', layout: saved }).layout,
    ).toEqual(state.layout)
    const hanging: LayoutItem = { ...item, mount: 'wall', elevation: 1.8, cx: 3, cz: 0.25 }
    expect(mountedWall(hanging, open)).toBeNull()
    const logo = makeAsset({
      function: 'signage',
      installation: 'wall',
      footprint: { w: 1, d: 0.05, h: 0.3 },
    })
    expect(
      placeCatalogItem(catalogItem(empty, logo, 0, 0), empty, open, { point: [3, 0] }, logo),
    ).toBeNull()
  },
)

it('真实墙旋转方向优先于角度更接近的开放红线', () => {
  const boundary: [number, number][] = [
    [0, 0],
    [6, 0],
    [6.2, 4],
    [0, 4],
  ]
  const space = { ...base, boundary, openEdges: [{ a: boundary[1]!, b: boundary[2]! }] }
  expect(snapRotation(87.5, { cx: 5.8, cz: 0.5, w: 1, d: 0.5 }, space).rotation).toBe(90)
})

it('广告机从真实墙移到开放边时仅作几何对齐，Alt 可关闭', () => {
  const asset = makeAsset({
    id: 'asset-3021147',
    function: 'screen',
    installation: 'embedded',
    footprint: { w: 1.465, d: 0.116, h: 0.846 },
  })
  const item = { ...catalogItem(empty, asset, 3, 1), mount: 'wall' as const, elevation: 1.5 }
  const state = initialEditorState({ ...empty, items: [item] })
  const move = {
    type: 'move' as const,
    id: item.id,
    cx: 3,
    cz: 4.08,
    snapTo: open,
    dragBoundary: open.boundary,
    asset,
  }
  const moved = editorReducer(state, move).layout.items[0]!
  expect(moved.cz).toBeCloseTo(4.058)
  expect(moved.mount).toBe('ceiling')
  expect(mountedWall(moved, open)).toBeNull()
  expect(editorReducer(state, { ...move, snapTo: null }).layout.items[0]!.cz).toBe(4.08)
})

it('吸附会将合法点击推出一米范围时回退到原位置', () => {
  const asset = makeAsset({ footprint: { w: 1, d: 0.5, h: 0.9 }, placeable: true })
  const other = { ...catalogItem(empty, asset, 4.5, 4.65), id: 'other', d: 0.2 }
  const layout = { ...empty, items: [other] }
  const item = catalogItem(layout, asset, 3, 4.72)
  const aligned = placeCatalogItem(item, layout, open, { point: [3, 4.72] }, asset)!
  expect(aligned).toMatchObject({ cx: 3, cz: 4.72 })
  expect(floorPlacementProblem(layout, open, aligned, 'point', asset)).toBeNull()
  expect(
    editorReducer(initialEditorState(layout), {
      type: 'placeFurniture',
      item: aligned,
      space: open,
      asset,
    }).layout.items,
  ).toHaveLength(2)
  expect(
    placeCatalogItem(item, layout, open, { point: [3, 4.72], snap: false }, asset),
  ).toMatchObject({ cz: 4.72 })
})
