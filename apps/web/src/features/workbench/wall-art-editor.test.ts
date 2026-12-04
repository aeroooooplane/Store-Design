import { expect, it } from 'vitest'
import {
  rectangleSpace,
  wallArtAsset,
  wallArtSize,
  wallArtFromEnd,
  wallArtFromCorner,
} from '@store/shared'
import { editorReducer, initialEditorState } from './editor-state.ts'

it('灯箱独立调整尺寸、旋转和撤销，安装状态由摆放决定', () => {
  const asset = wallArtAsset()
  const space = rectangleSpace(8, 6, 3.2)
  let state = editorReducer(initialEditorState({ schemaVersion: 3, planning: null, items: [] }), {
    type: 'add',
    asset,
    cx: 4,
    cz: 0,
    space,
  })
  const id = state.layout.items[0]!.id
  state = editorReducer(state, { type: 'resizeWallArt', id, width: 1.777, height: 1.234, space })
  expect(wallArtSize(state.layout.items[0]!)).toEqual({ w: 1.777, d: 0.08, h: 1.234 })
  const resized = state.layout
  state = editorReducer(state, { type: 'rotate', id, asset })
  expect(wallArtSize(state.layout.items[0]!)).toEqual({ w: 1.777, d: 0.08, h: 1.234 })
  state = editorReducer(state, { type: 'undo' })
  expect(state.layout).toEqual(resized)
  state = editorReducer(state, { type: 'redo' })
  expect(state.layout.items[0]!.rotation).toBe(90)
  const mounted = editorReducer(state, {
    type: 'setMount',
    id,
    mount: 'wall',
    space,
    front: '+Z',
  })
  expect(mounted.layout.items[0]!.mount).toBe('embedded')
  const locked = {
    ...state,
    layout: {
      ...state.layout,
      items: state.layout.items.map((item) => ({ ...item, locked: true })),
    },
  }
  expect(
    editorReducer(locked, { type: 'resizeWallArt', id, width: 2, height: 2, space }).layout,
  ).toEqual(locked.layout)
})

it('添加优先内嵌包板，拖向店内贴面，拉远变悬空，拖回恢复内嵌', () => {
  const space = rectangleSpace(8, 6, 3.2)
  const fixture = {
    id: 'partition-1',
    kind: 'hollow_partition' as const,
    cx: 4,
    cz: 3,
    w: 4,
    d: 0.3,
    h: 3,
  }
  const asset = wallArtAsset()
  let state = editorReducer(
    initialEditorState({ schemaVersion: 3, planning: null, items: [], fixtures: [fixture] }),
    { type: 'add', asset, cx: 4, cz: 1.5, space },
  )
  const id = state.layout.items[0]!.id
  expect(state.layout.items[0]).toMatchObject({
    mount: 'embedded',
    cz: 2.89,
    w: 1.7,
    d: 0.08,
    h: 0.98,
  })
  const move = (cz: number) => {
    state = editorReducer(state, { type: 'move', id, cx: 4, cz, snapTo: space, front: '+Z' })
  }
  move(2.79)
  expect(state.layout.items[0]).toMatchObject({ mount: 'wall', cz: 2.81 })
  move(2.4)
  expect(state.layout.items[0]).toMatchObject({ mount: 'ceiling', cz: 2.4 })
  move(2.9)
  expect(state.layout.items[0]).toMatchObject({ mount: 'embedded', cz: 2.89 })
})

it.each(['wall', 'embedded', 'ceiling'] as const)(
  '%s灯箱数值修改固定顶中，角点拖动固定对角，支持撤回与重做',
  (mount) => {
    const original = {
      id: 'art',
      assetId: wallArtAsset().id,
      function: 'signage' as const,
      name: '灯箱',
      locked: false,
      placeholder: false,
      cx: 0.5,
      cz: 0.04,
      w: 0.8,
      d: 0.08,
      h: 0.6,
      rotation: 0,
      elevation: 1.75,
      mount,
      lightboxProduct: 'x6' as const,
      lightboxRatioLocked: false,
    }
    const space = rectangleSpace(8, 6, 3.2)
    const initial = initialEditorState({ schemaVersion: 3, planning: null, items: [original] })
    let state = editorReducer(initial, {
      type: 'resizeWallArt',
      id: 'art',
      width: 2.4,
      height: 1.1,
      space,
    })
    const topMid = (item: { cx: number; cz: number; elevation?: number; h: number }) => [
      item.cx,
      item.cz,
      (item.elevation ?? 0) + item.h,
    ]
    expect(topMid(state.layout.items[0]!)).toEqual([0.5, 0.04, 2.35])
    expect(state.layout.items[0]).toMatchObject({ mount, lightboxProduct: 'x6', elevation: 1.25 })
    const end = wallArtFromEnd(state.layout.items[0]!, -1, [-1, 0.04])
    state = editorReducer(state, {
      type: 'resizeWallArt',
      id: 'art',
      width: end.w,
      height: end.h,
      space,
      group: 'drag',
    })
    const corner = wallArtFromCorner(
      state.layout.items[0]!,
      { x: 1, y: -1 },
      { plan: [2.5, 0.04], y: 0.85 },
    )
    state = editorReducer(state, {
      type: 'resizeWallArt',
      id: 'art',
      width: corner.w,
      height: corner.h,
      at: corner,
      space,
      group: 'drag',
    })
    const dragged = state.layout.items[0]!
    expect(dragged.cx - dragged.w / 2).toBeCloseTo(-1, 8)
    expect(dragged.elevation! + dragged.h).toBeCloseTo(2.35, 8)
    expect(dragged).toMatchObject({ mount, elevation: 0.85, lightboxProduct: 'x6' })
    expect(state.past).toHaveLength(2)
    const done = state.layout
    state = editorReducer(state, { type: 'undo' })
    expect(state.layout.items[0]).toMatchObject({ w: 2.4, h: 1.1, elevation: 1.25 })
    expect(editorReducer(state, { type: 'redo' }).layout).toEqual(done)
    expect(
      editorReducer(state, { type: 'resizeWallArt', id: 'art', width: 2, height: 3, space }),
    ).toBe(state)
  },
)
it('矮隔板上的灯箱改尺寸保留自定义顶高，不再次吸附居中', () => {
  const item = {
    id: 'art',
    assetId: wallArtAsset().id,
    function: 'signage' as const,
    name: '灯箱',
    locked: false,
    placeholder: false,
    cx: 4,
    cz: 2.81,
    w: 1.7,
    d: 0.08,
    h: 0.6,
    rotation: 0,
    elevation: 0.48,
    mount: 'wall' as const,
  }
  const state = initialEditorState({
    schemaVersion: 3,
    planning: null,
    items: [item],
    fixtures: [{ id: 'low', kind: 'hollow_partition', cx: 4, cz: 3, w: 4, d: 0.3, h: 1.3 }],
  })
  const changed = editorReducer(state, {
    type: 'resizeWallArt',
    id: 'art',
    width: 2,
    height: 0.5,
    space: rectangleSpace(8, 6, 3.2),
  })
  expect(changed.layout.items[0]).toMatchObject({
    cx: 4,
    cz: 2.81,
    h: 0.5,
    elevation: 0.58,
    mount: 'wall',
  })
})
