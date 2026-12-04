import { useReducer } from 'react'
import { afterEach, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { LayoutSchema, rectangleSpace, wallArtAsset, wallArtSize } from '@store/shared'
import { catalogItem, editorReducer, initialEditorState } from '../editor-state.ts'
import { PropertiesPanel } from '../plan-editor/PropertiesPanel.tsx'
vi.mock('./canvas.ts', () => ({ lightboxCanvas: vi.fn(() => new Promise(() => {})) }))
afterEach(cleanup)
const space = rectangleSpace(8, 6, 3.2),
  asset = wallArtAsset()
function Harness({
  market = 'domestic',
  square = false,
}: {
  market?: 'domestic' | 'overseas'
  square?: boolean
}) {
  const item = {
    ...catalogItem(
      LayoutSchema.parse({ schemaVersion: 3, items: [], planning: null }),
      asset,
      2,
      0,
    ),
    mount: 'wall' as const,
    elevation: 1.42,
    ...(square ? { w: 1, h: 1 } : {}),
  }
  const [state, dispatch] = useReducer(
    editorReducer,
    initialEditorState(LayoutSchema.parse({ schemaVersion: 3, items: [item], planning: null })),
  )
  const selected = state.layout.items[0]!
  return (
    <>
      <PropertiesPanel
        selected={selected}
        market={market}
        space={space}
        assetMap={new Map([[asset.id, asset]])}
        dispatch={dispatch}
        onRotate={() => {}}
      />
      <output aria-label="尺寸和高度">
        {JSON.stringify({
          ...wallArtSize(selected),
          elevation: selected.elevation,
          product: selected.lightboxProduct,
        })}
      </output>
      <button onClick={() => dispatch({ type: 'undo' })}>测试撤回</button>
    </>
  )
}
it('国内可切产品与方向，互换宽高保留顶边、解锁后单改高度可变向并撤回', () => {
  render(<Harness />)
  expect(screen.getByLabelText<HTMLSelectElement>('灯箱产品').value).toBe('luna')
  fireEvent.change(screen.getByLabelText('灯箱产品'), { target: { value: 'x6' } })
  fireEvent.click(screen.getByRole('button', { name: '竖版' }))
  expect(JSON.parse(screen.getByLabelText('尺寸和高度').textContent)).toMatchObject({
    w: 0.98,
    h: 1.7,
    elevation: 0.7,
    product: 'x6',
  })
  expect(screen.getByRole('button', { name: '竖版' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: '比例已锁' }))
  const height = screen.getByRole('spinbutton', { name: '画面高度（mm）' })
  fireEvent.change(height, { target: { value: '900' } })
  fireEvent.blur(height)
  expect(screen.getByRole('button', { name: '横版' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: '测试撤回' }))
  expect(screen.getByRole('button', { name: '竖版' }).getAttribute('aria-pressed')).toBe('true')
})
it('海外使用英文产品名且可切换五款；正方形只能按横版显示', () => {
  const { unmount } = render(<Harness market="overseas" />)
  expect(screen.getByLabelText<HTMLSelectElement>('灯箱产品').value).toBe('luna')
  expect(screen.getByRole('option', { name: 'ANTIGRAVITY A1' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('灯箱产品'), { target: { value: 'ag' } })
  expect(JSON.parse(screen.getByLabelText('尺寸和高度').textContent).product).toBe('ag')
  unmount()
  render(<Harness square />)
  expect(screen.getByRole('button', { name: '横版' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '竖版' }).disabled).toBe(true)
})
