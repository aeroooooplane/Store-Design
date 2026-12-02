import { describe, expect, it } from 'vitest'
import { LayoutSchema, rectangleSpace, WALL_ART_ID, validateLayout } from '@store/shared'
import type { Fixture, LayoutItem } from '@store/shared'
import { wallClearanceCenter } from './wall-clearance.ts'
import { editorReducer, initialEditorState } from '../editor-state.ts'

export const space = rectangleSpace(10, 6, 3.2)
export const panel = (patch: Partial<LayoutItem> = {}): LayoutItem => ({
  id: 'panel',
  assetId: WALL_ART_ID,
  name: '灯箱',
  function: 'signage',
  cx: 3,
  cz: -0.04,
  w: 1.7,
  d: 0.08,
  h: 0.98,
  rotation: 0,
  mount: 'embedded',
  elevation: 1.42,
  locked: false,
  placeholder: false,
  ...patch,
})
export const cabinet = (patch: Partial<LayoutItem> = {}): LayoutItem => ({
  ...panel(),
  id: 'cabinet',
  assetId: null,
  name: '配件柜',
  function: 'accessory_cabinet',
  cx: 1,
  cz: 0.25,
  w: 2,
  d: 0.5,
  h: 2.4,
  mount: 'floor',
  ...patch,
})
const centre = (item: LayoutItem, others: LayoutItem[] = [], fixtures: Fixture[] = []) =>
  wallClearanceCenter(item, space, [item, ...others], fixtures, '+Z')

describe('墙面净空居中', () => {
  it('空墙按完整墙段居中，贴墙和内嵌均保留原来的深度', () => {
    expect(centre(panel())).toEqual({ position: { cx: 5, cz: -0.04 }, length: 10 })
    expect(centre(panel({ mount: 'wall', cz: 0.04 }))).toEqual({
      position: { cx: 5, cz: 0.04 },
      length: 10,
    })
  })
  it('配件柜与徕卡墙作为左右边界，即便它们的高度不与画面重叠', () => {
    const right = panel({
      id: 'leica',
      assetId: null,
      name: '徕卡墙组合',
      w: 2,
      d: 0.025,
      cx: 9,
      cz: 0.0125,
      mount: 'wall',
      h: 0.5,
      elevation: 2.5,
    })
    expect(centre(panel(), [cabinet({ h: 0.8 }), right])).toEqual({
      position: { cx: 5, cz: -0.04 },
      length: 6,
    })
    expect(centre(panel(), [cabinet()])).toEqual({ position: { cx: 6, cz: -0.04 }, length: 8 })
  })
  it('以最近的左右内容分段，不跨过另一块广告机，也不受数组顺序影响', () => {
    const ad = panel({ id: 'ad', name: '75寸广告机', function: 'screen', cx: 7, w: 2 })
    const left = cabinet()
    expect(centre(panel(), [ad, left])).toEqual({ position: { cx: 4, cz: -0.04 }, length: 4 })
    expect(centre(panel(), [left, ad])).toEqual(centre(panel(), [ad, left]))
  })
  it('不把墙背面道具、房间中央道具和相邻墙道具当作当前面的边界', () => {
    const back = panel({ id: 'back', cx: 2, cz: -0.24, mount: 'wall', rotation: 180 })
    const side = panel({ id: 'side', cx: 10.04, cz: 3, w: 0.08, d: 1.7, rotation: 90 })
    expect(centre(panel(), [back, side, cabinet({ cz: 3 })])).toEqual({
      position: { cx: 5, cz: -0.04 },
      length: 10,
    })
  })
  it('外墙使用自己这一侧的净空，不受内侧配件柜影响', () => {
    const outer = panel({ cz: -0.16, rotation: 180 })
    expect(centre(outer, [cabinet()])).toEqual({ position: { cx: 5, cz: -0.16 }, length: 10 })
  })
  it('竖向墙面沿z方向居中，保持旋转与厚度不变', () => {
    const vertical = panel({ cx: 10.04, cz: 1.4, w: 0.08, d: 1.7, rotation: 90 })
    expect(centre(vertical)).toEqual({ position: { cx: 10.04, cz: 3 }, length: 6 })
  })
  it('门洞截断当前净空，不能越过门洞取整面墙的中点', () => {
    const opened = {
      ...space,
      entrances: [],
      openEdges: [{ a: [4, 0] as [number, number], b: [6, 0] as [number, number] }],
    }
    expect(wallClearanceCenter(panel(), opened, [panel()])).toEqual({
      position: { cx: 2, cz: -0.04 },
      length: 4,
    })
  })
  it('空心隔板以端点及同一侧的内容为边界，另一面保持独立', () => {
    const fixture: Fixture = {
      id: 'partition',
      kind: 'hollow_partition',
      cx: 5,
      cz: 3,
      w: 8,
      d: 0.2,
      h: 2.6,
    }
    const item = panel({ cx: 3.5, cz: 2.94, rotation: 180 })
    const left = cabinet({ cx: 2, cz: 2.65, w: 1 })
    const right = panel({
      id: 'leica',
      assetId: null,
      name: '徕卡墙',
      cx: 7,
      cz: 2.875,
      w: 1,
      d: 0.05,
      mount: 'wall',
      rotation: 180,
    })
    const back = panel({ id: 'back', cz: 3.14, w: 1, mount: 'wall' })
    expect(centre(item, [left, right, back], [fixture])).toEqual({
      position: { cx: 4.5, cz: 2.94 },
      length: 4,
    })
  })
  it('横向重叠或局部净空不足时给出原因，不跳去另一段净空', () => {
    expect(centre(panel({ cx: 1 }), [cabinet()])).toHaveProperty('reason')
    expect(
      centre(panel({ cx: 4.5 }), [
        cabinet({ cx: 2, w: 4 }),
        cabinet({ id: 'right', cx: 7.5, w: 5 }),
      ]),
    ).toEqual({ reason: '当前净空长度不足以容纳该模型' })
  })
  it('锁定、悬空和非广告机/灯箱不能触发居中', () => {
    for (const item of [panel({ locked: true }), panel({ mount: 'ceiling', cz: 1 }), cabinet()])
      expect(centre(item)).toHaveProperty('reason')
  })
  it('相交隔板也截断墙面净空', () => {
    const fixture: Fixture = {
      id: 'divider',
      kind: 'hollow_partition',
      cx: 7,
      cz: 1,
      w: 0.2,
      d: 2,
      h: 3.2,
    }
    expect(centre(panel(), [], [fixture])).toEqual({
      position: { cx: 3.45, cz: -0.04 },
      length: 6.9,
    })
  })
})

it('居中作为独立撤回步骤保存，尺寸、安装高度、朝向和自定义画面均保持', () => {
  const item = panel({
    artwork: {
      fileId: '00000000-0000-4000-8000-000000000001',
      width: 900,
      height: 600,
      name: '画面',
      fit: 'contain',
    },
  })
  const layout = LayoutSchema.parse({
    schemaVersion: 3,
    items: [item, cabinet()],
    fixtures: [],
    planning: null,
  })
  const original = initialEditorState(layout)
  const centred = editorReducer(original, { type: 'centerOnWall', id: item.id, space, front: '+Z' })
  expect(centred.layout.items[0]).toEqual({ ...item, cx: 6 })
  expect(centred.past).toHaveLength(1)
  expect(LayoutSchema.parse(JSON.parse(JSON.stringify(centred.layout)))).toEqual(centred.layout)
  expect(editorReducer(centred, { type: 'undo' }).layout).toEqual(original.layout)
  const redone = editorReducer(editorReducer(centred, { type: 'undo' }), { type: 'redo' })
  expect(redone.layout).toEqual(centred.layout)
  expect(editorReducer(redone, { type: 'centerOnWall', id: item.id, space, front: '+Z' })).toBe(
    redone,
  )
  expect(editorReducer(original, { type: 'centerOnWall', id: 'missing', space, front: '+Z' })).toBe(
    original,
  )
})

it('墙边固定柱作为净空边界，居中后不新增布局硬错误', () => {
  const columnSpace = {
    ...space,
    obstacles: [
      {
        kind: 'column' as const,
        polygon: [
          [4.8, 0],
          [5.2, 0],
          [5.2, 0.5],
          [4.8, 0.5],
        ] as [number, number][],
        height: null,
        label: '墙边柱',
      },
    ],
  }
  const item = panel({ mount: 'wall', cz: 0.04 })
  const result = wallClearanceCenter(item, columnSpace, [item])
  expect(result).toEqual({ position: { cx: 2.4, cz: 0.04 }, length: 4.8 })
  if ('reason' in result) throw new Error(result.reason)
  expect(
    validateLayout(columnSpace, {
      schemaVersion: 3,
      items: [{ ...item, ...result.position }],
      planning: null,
    }).filter((issue) => issue.severity === 'error'),
  ).toEqual([])
})

it('墙后固定柱不影响当前侧的净空', () => {
  const behind = {
    ...space,
    obstacles: [
      {
        kind: 'column' as const,
        polygon: [
          [4.8, -0.8],
          [5.2, -0.8],
          [5.2, -0.4],
          [4.8, -0.4],
        ] as [number, number][],
        height: null,
        label: null,
      },
    ],
  }
  expect(wallClearanceCenter(panel(), behind, [panel()])).toEqual({
    position: { cx: 5, cz: -0.04 },
    length: 10,
  })
})

it('模型中心仍在净空但边缘伸入450毫米时禁用，保持原状态', () => {
  const item = panel({ cx: 4.6 })
  const other = cabinet({ cx: 6, w: 2 })
  expect(centre(item, [other])).toEqual({
    reason: '当前位置与其他内容横向重叠，请先移入要居中的净空',
  })
  const state = initialEditorState({ schemaVersion: 3, items: [item, other], planning: null })
  expect(editorReducer(state, { type: 'centerOnWall', id: item.id, space, front: '+Z' })).toBe(
    state,
  )
})

it('目标位置若与未吸附的悬空内容冲突，不执行产生硬错误的居中', () => {
  const item = panel({ mount: 'wall', cz: 0.04 })
  const floating = panel({ id: 'floating', cx: 5, cz: 0.15, d: 0.2, mount: 'ceiling' })
  expect(centre(item, [floating])).toHaveProperty('reason')
})
