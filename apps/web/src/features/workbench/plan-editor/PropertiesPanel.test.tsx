import { useReducer } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { editorReducer, initialEditorState } from '../editor-state.ts'
import type { Fixture, LayoutItem, Space } from '@store/shared'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { PropertiesPanel } from './PropertiesPanel.tsx'

const space: Space = {
  schemaVersion: 1,
  boundary: [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ],
  height: 3.2,
  entrances: [],
  openEdges: [],
  obstacles: [],
  calibration: null,
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})

afterEach(cleanup)

it('moves a model only once when Enter leaves an edited position', () => {
  const dispatch = vi.fn()
  const item: LayoutItem = {
    id: 'table',
    assetId: null,
    name: '中岛桌',
    function: 'island_table',
    w: 1.2,
    d: 0.8,
    h: 0.9,
    cx: 2,
    cz: 3,
    rotation: 0,
    placeholder: false,
    locked: false,
  }
  render(
    <PropertiesPanel
      selected={item}
      space={space}
      assetMap={new Map()}
      dispatch={dispatch}
      onRotate={vi.fn()}
    />,
  )
  const field = screen.getByRole('spinbutton', { name: '水平位置' })
  field.focus()
  for (const value of ['', '1', '12', '1250']) fireEvent.change(field, { target: { value } })
  expect(dispatch).not.toHaveBeenCalled()
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(document.activeElement).not.toBe(field)
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: 'move', id: 'table', cx: 1.25, cz: 3 })
})

it('applies partition height before outside pointer actions and preserves a cleared dimension', () => {
  const dispatch = vi.fn()
  const fixture: Fixture = {
    id: 'partition',
    kind: 'hollow_partition',
    cx: 2,
    cz: 3,
    w: 2,
    d: 0.2,
    h: 3.2,
  }
  render(
    <>
      <button type="button">平面画布</button>
      <PropertiesPanel
        selected={null}
        fixture={fixture}
        space={space}
        assetMap={new Map()}
        dispatch={dispatch}
        onRotate={vi.fn()}
      />
    </>,
  )
  const height = screen.getByRole('spinbutton', { name: '高度' })
  height.focus()
  fireEvent.change(height, { target: { value: '2500' } })
  expect(dispatch).not.toHaveBeenCalled()
  fireEvent.pointerDown(screen.getByRole('button', { name: '平面画布' }))
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({
    type: 'updateFixture',
    id: 'partition',
    patch: { h: 2.5 },
    group: null,
  })
  const length = screen.getByRole<HTMLInputElement>('spinbutton', { name: '长度' })
  fireEvent.change(length, { target: { value: '' } })
  fireEvent.blur(length)
  expect(length.value).toBe('2000')
  expect(dispatch).toHaveBeenCalledTimes(1)
})

it('sets an existing partition to the current layer height in its own undo step', () => {
  const fixture: Fixture = {
    id: 'partition',
    kind: 'hollow_partition',
    cx: 2,
    cz: 3,
    w: 2,
    d: 0.2,
    h: 2.4,
  }

  function Editor() {
    const [state, dispatch] = useReducer(
      editorReducer,
      initialEditorState({ schemaVersion: 3, items: [], fixtures: [fixture], planning: null }),
    )
    return (
      <>
        <button type="button" onClick={() => dispatch({ type: 'undo' })}>
          撤回
        </button>
        <PropertiesPanel
          selected={null}
          fixture={state.layout.fixtures?.[0]}
          space={{ ...space, height: 2.873 }}
          assetMap={new Map()}
          dispatch={dispatch}
          onRotate={vi.fn()}
        />
      </>
    )
  }

  render(<Editor />)
  const height = screen.getByRole<HTMLInputElement>('spinbutton', { name: '高度' })
  const setFullHeight = screen.getByRole('button', { name: '通高' })
  const undo = screen.getByRole('button', { name: '撤回' })
  expect(height.value).toBe('2400')
  height.focus()
  fireEvent.change(height, { target: { value: '2550' } })
  fireEvent.keyDown(height, { key: 'Enter' })
  expect(height.value).toBe('2550')
  fireEvent.click(setFullHeight)
  expect(height.value).toBe('2873')
  fireEvent.click(setFullHeight)
  fireEvent.click(undo)
  expect(height.value).toBe('2550')
  fireEvent.click(undo)
  expect(height.value).toBe('2400')
})

it('灯箱净空居中按完整布局计算并沿用撤回和数值输入', () => {
  const item: LayoutItem = {
    id: 'lightbox',
    assetId: 'asset-90000003',
    name: '灯箱',
    function: 'signage',
    cx: 3,
    cz: -0.04,
    w: 1.7,
    d: 0.08,
    h: 0.98,
    mount: 'embedded',
    elevation: 1.42,
    rotation: 0,
    locked: false,
    placeholder: false,
  }
  const cabinet: LayoutItem = {
    ...item,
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
  }
  function Editor() {
    const [state, dispatch] = useReducer(
      editorReducer,
      initialEditorState({
        schemaVersion: 3,
        items: [item, cabinet],
        fixtures: [],
        planning: null,
      }),
    )
    return (
      <>
        <button type="button" onClick={() => dispatch({ type: 'undo' })}>
          撤回居中
        </button>
        <PropertiesPanel
          selected={state.layout.items[0]!}
          layout={state.layout}
          space={space}
          assetMap={new Map()}
          dispatch={dispatch}
          onRotate={vi.fn()}
        />
      </>
    )
  }
  render(<Editor />)
  fireEvent.click(screen.getByRole('button', { name: '平面位置' }))
  const x = screen.getByRole<HTMLInputElement>('spinbutton', { name: '水平位置' })
  const z = screen.getByRole<HTMLInputElement>('spinbutton', { name: '垂直位置' })
  const height = screen.getByRole<HTMLInputElement>('spinbutton', { name: '离地高度（mm）' })
  expect(x.value).toBe('3000')
  fireEvent.click(screen.getByRole('button', { name: '净空居中' }))
  // This fixture is 8m wide: cabinet ends at 2m, the clear interval is [2,8].
  expect(x.value).toBe('5000')
  expect(z.value).toBe('-40')
  expect(height.value).toBe('1420')
  fireEvent.click(screen.getByRole('button', { name: '撤回居中' }))
  expect(x.value).toBe('3000')
})

it('广告机悬空时禁用居中并解释原因，电子水牌不显示入口', () => {
  const item: LayoutItem = {
    id: 'ad',
    assetId: null,
    name: '75寸广告机',
    function: 'screen',
    cx: 3,
    cz: 2,
    w: 1.7,
    d: 0.08,
    h: 0.98,
    mount: 'ceiling',
    elevation: 1.42,
    rotation: 0,
    locked: false,
    placeholder: false,
  }
  const props = { space, assetMap: new Map(), dispatch: vi.fn(), onRotate: vi.fn() }
  const view = render(<PropertiesPanel selected={item} {...props} />)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '净空居中' }).disabled).toBe(true)
  expect(screen.getByRole('button', { name: '净空居中' }).getAttribute('title')).toContain(
    '先将模型吸附',
  )
  view.rerender(
    <PropertiesPanel selected={{ ...item, name: '电子水牌', mount: 'floor' }} {...props} />,
  )
  expect(screen.queryByRole('button', { name: '净空居中' })).toBeNull()
})
