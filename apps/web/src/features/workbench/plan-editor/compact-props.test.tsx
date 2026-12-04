import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  customLogoAsset,
  rectangleSpace,
  LayoutSchema,
  assetFitProblem,
  wallArtSize,
} from '@store/shared'
import type { Asset } from '@store/shared'
import { PropertiesPanel } from './PropertiesPanel.tsx'
import { editorReducer, initialEditorState, catalogItem } from '../editor-state.ts'
afterEach(cleanup)
const space = rectangleSpace(8, 6, 3.2),
  asset = customLogoAsset(),
  empty = LayoutSchema.parse({ schemaVersion: 3, items: [], fixtures: [], planning: null })
const logo = { ...catalogItem(empty, asset, 2, 2), elevation: 1.5, mount: 'wall' as const }
it('LOGO独立宽高能通过保存校验，旋转与撤回保留实际尺寸', () => {
  const initial = initialEditorState({ ...empty, items: [logo] })
  const edited = editorReducer(initial, {
    type: 'resizeLogo',
    id: logo.id,
    width: 2,
    height: 0.5,
    locked: false,
    asset,
    space,
  })
  const item = edited.layout.items[0]!
  expect(wallArtSize(item)).toMatchObject({ w: 2, h: 0.5 })
  expect(assetFitProblem(item, asset)).toBeNull()
  expect(LayoutSchema.parse(edited.layout).items[0]).toEqual(item)
  const turned = editorReducer(edited, { type: 'rotate', id: item.id, by: 90, asset })
  expect(wallArtSize(turned.layout.items[0]!)).toMatchObject({ w: 2, h: 0.5 })
  expect(editorReducer(turned, { type: 'undo' }).layout).toEqual(edited.layout)
})
it('LOGO默认锁定，复制与删除均为标题小按钮', () => {
  const dispatch = vi.fn(),
    copy = vi.fn()
  render(
    <PropertiesPanel
      selected={logo}
      assetMap={new Map([[asset.id, asset]])}
      space={space}
      dispatch={dispatch}
      onRotate={vi.fn()}
      onDuplicate={copy}
    />,
  )
  expect(screen.getByRole('button', { name: '锁定比例' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: '复制同款' }))
  expect(copy).toHaveBeenCalledOnce()
  const width = screen.getByRole('spinbutton', { name: '宽度' })
  fireEvent.change(width, { target: { value: '2000' } })
  fireEvent.blur(width)
  expect(dispatch).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'resizeLogo', locked: true, width: 2 }),
  )
  fireEvent.click(screen.getByRole('button', { name: '平面位置' }))
  expect(screen.getByRole('group', { name: '平面位置' })).toBeDefined()
  fireEvent.keyDown(screen.getByRole('button', { name: '平面位置' }), { key: 'Escape' })
  expect(screen.queryByRole('group', { name: '平面位置' })).toBeNull()
})
it('隔板按长短边命名，无平面位置入口并支持矮墙', () => {
  const dispatch = vi.fn()
  render(
    <PropertiesPanel
      selected={null}
      fixture={{ id: 'f', kind: 'hollow_partition', cx: 2, cz: 2, w: 0.12, d: 2, h: 3.2 }}
      space={space}
      assetMap={new Map()}
      dispatch={dispatch}
      onRotate={vi.fn()}
    />,
  )
  expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: '长度' }).value).toBe('2000')
  expect(screen.queryByRole('button', { name: '平面位置' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '矮墙' }))
  expect(dispatch).toHaveBeenLastCalledWith({
    type: 'updateFixture',
    id: 'f',
    patch: { h: 1.2 },
    group: null,
  })
})
it('广告机换规格保留顶边中点、画面及横竖方向，越过地面拒绝', () => {
  const a = {
    ...asset,
    id: 'asset-11479197',
    name: '75寸广告机',
    function: 'screen',
    footprint: { w: 1.69, d: 0.05, h: 0.958 },
  } as Asset
  const b = { ...a, id: 'asset-11525433', footprint: { w: 1.94, d: 0.05, h: 1.12 } }
  const item = { ...catalogItem(empty, a, 3, 2), elevation: 1.2, mount: 'wall' as const }
  const state = initialEditorState({ ...empty, items: [item] })
  const next = editorReducer(state, {
    type: 'setScreenSize',
    id: item.id,
    asset: b,
    spaceHeight: 3.2,
  }).layout.items[0]!
  expect(next.cx).toBe(item.cx)
  expect(next.cz).toBe(item.cz)
  expect(next.elevation! + next.h).toBeCloseTo(item.elevation + item.h)
  expect(next.assetId).toBe(b.id)
  expect(
    editorReducer(initialEditorState({ ...empty, items: [{ ...item, elevation: 0 }] }), {
      type: 'setScreenSize',
      id: item.id,
      asset: b,
      spaceHeight: 3.2,
    }).layout.items[0]!.assetId,
  ).toBe(a.id)
})

it('标准标识的平面位置收进离地右侧并保留位置编辑', () => {
  const standard = { ...asset, id: 'asset-standard-logo', name: '影石标识' }
  const item = { ...logo, assetId: standard.id, name: standard.name }
  const dispatch = vi.fn()
  render(
    <PropertiesPanel
      selected={item}
      assetMap={new Map([[standard.id, standard]])}
      space={space}
      dispatch={dispatch}
      onRotate={vi.fn()}
    />,
  )
  expect(screen.queryByRole('spinbutton', { name: '水平位置' })).toBeNull()
  expect(screen.queryByRole('spinbutton', { name: '垂直位置' })).toBeNull()
  const button = screen.getByRole('button', { name: '平面位置' })
  expect(button.closest('.cp-row')?.textContent).toContain('离地')
  fireEvent.click(button)
  const x = screen.getByRole('spinbutton', { name: '水平位置' })
  fireEvent.change(x, { target: { value: '2800' } })
  fireEvent.blur(x)
  expect(dispatch).toHaveBeenLastCalledWith({ type: 'move', id: item.id, cx: 2.8, cz: item.cz })
  fireEvent.keyDown(screen.getByRole('group', { name: '平面位置' }), { key: 'Escape' })
  expect(screen.queryByRole('spinbutton', { name: '水平位置' })).toBeNull()
})
