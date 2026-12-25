import { cleanup, render, fireEvent } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  attachedStools,
  LayoutSchema,
  modelBox,
  rectangleSpace,
  sameLayoutProps,
} from '@store/shared'
import type { LayoutItem, Layout } from '@store/shared'
import { PropertiesPanel } from './plan-editor/PropertiesPanel.tsx'
import { editorReducer, initialEditorState } from './editor-state.ts'
import { PlanView } from './PlanView.tsx'

afterEach(cleanup)
const space = rectangleSpace(8, 6, 3)
function desk(assetId: string): LayoutItem {
  return {
    id: 'table',
    assetId,
    function: 'unboxing_table',
    name: '开箱桌',
    cx: 3,
    cz: 3,
    rotation: 0,
    w: 1.8,
    d: 1,
    h: 0.907,
    locked: false,
    placeholder: false,
  }
}
it.each([
  ['1788391', 4],
  ['666964', 2],
  ['16469753', 4],
  ['41277543', 4],
  ['90000612', 2],
] as const)('开箱桌 %s 只隐藏本桌配凳，支持恢复、撤销与保存', (number, count) => {
  const item = desk('asset-' + number)
  const layout: Layout = {
    schemaVersion: 3,
    planning: null,
    items: [item, { ...item, id: 'other', cx: 6 }],
  }
  const dispatch = vi.fn()
  const view = (selected: LayoutItem) => (
    <PropertiesPanel
      selected={selected}
      space={space}
      assetMap={new Map()}
      dispatch={dispatch}
      onRotate={vi.fn()}
    />
  )
  const panel = render(view(item))
  fireEvent.click(panel.getByRole('button', { name: '隐藏坐凳' }))
  expect(dispatch).toHaveBeenCalledWith({ type: 'toggleStools', id: item.id })
  const state = editorReducer(initialEditorState(layout), { type: 'toggleStools', id: item.id })
  expect(state.dirty).toBe(true)
  const saved = LayoutSchema.parse(JSON.parse(JSON.stringify(state.layout)))
  expect(sameLayoutProps(layout, saved)).toBe(false)
  expect(attachedStools(saved.items[0]!)).toHaveLength(0)
  expect(attachedStools(saved.items[1]!)).toHaveLength(count)
  panel.rerender(view(saved.items[0]!))
  expect(panel.getByRole('button', { name: '显示坐凳' })).toBeTruthy()
  const plan = render(<PlanView space={space} title="图纸" layout={saved} />)
  expect(plan.container.querySelectorAll('.plan-attached-stool')).toHaveLength(count)
  expect(editorReducer(state, { type: 'toggleStools', id: item.id }).layout).toEqual(layout)
  const undo = editorReducer(state, { type: 'undo' })
  expect(undo.layout).toEqual(layout)
  expect(editorReducer(undo, { type: 'redo' }).layout).toEqual(state.layout)
})
it('隐藏后不再计入凳子范围，边桌恢复时转动完整占位', () => {
  const item = { ...desk('asset-90000612'), d: 0.5 }
  expect(modelBox(item, {})).toMatchObject({ cz: 3.265, d: 1.03 })
  expect(modelBox({ ...item, hideStools: true }, {})).toMatchObject({ cz: 3, d: 0.5 })
  expect(modelBox({ ...item, rotation: 90 }, {}).w).toBeCloseTo(1.03)
})
it('锁定桌和单凳不执行显隐', () => {
  const d = desk('asset-1788391')
  for (const it of [
    { ...d, locked: true },
    { ...d, function: 'seating' as const },
  ]) {
    const state = initialEditorState({ schemaVersion: 3, planning: null, items: [it] })
    expect(editorReducer(state, { type: 'toggleStools', id: it.id })).toBe(state)
  }
})
