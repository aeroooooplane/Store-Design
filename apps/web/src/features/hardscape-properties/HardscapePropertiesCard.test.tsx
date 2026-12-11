import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  HardscapePropertiesCard,
  HardscapeNumberField,
  HardscapeSection,
  HardscapeSelectField,
} from './HardscapePropertiesCard.tsx'

afterEach(cleanup)
function setup(extra = {}) {
  const handlers = {
    onSave: vi.fn(),
    onUndo: vi.fn(),
    onDeselect: vi.fn(),
    onCommit: vi.fn(),
    onChoice: vi.fn(),
  }
  const view = render(
    <HardscapePropertiesCard kind="facade" objectName="A 面" dirty canUndo {...handlers} {...extra}>
      <HardscapeSection title="定位与尺寸" help="按现有门头定位参数编辑">
        <HardscapeSelectField label="所在边" value="1" onChange={handlers.onChoice}>
          <option value="1">第 1 边</option>
          <option value="2">第 2 边</option>
        </HardscapeSelectField>
        <HardscapeNumberField label="总宽" value={4350} onCommit={handlers.onCommit} />
      </HardscapeSection>
    </HardscapePropertiesCard>,
  )
  return { ...handlers, ...view }
}
it('shows the selected object and sends save, undo and deselect to the owner', () => {
  const h = setup()
  expect(screen.getByRole('region', { name: /门头.*A 面/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  fireEvent.click(screen.getByRole('button', { name: '撤销门头修改' }))
  fireEvent.click(screen.getByRole('button', { name: '取消选中门头' }))
  expect(h.onSave).toHaveBeenCalledOnce()
  expect(h.onUndo).toHaveBeenCalledOnce()
  expect(h.onDeselect).toHaveBeenCalledOnce()
})
it('commits a dimension only on Enter or blur and cancels local typing with Escape', () => {
  const h = setup()
  const field = screen.getByLabelText('总宽')
  fireEvent.change(field, { target: { value: '4500' } })
  expect(h.onCommit).not.toHaveBeenCalled()
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(h.onCommit).toHaveBeenLastCalledWith('4500')
  fireEvent.change(field, { target: { value: '4700' } })
  field.focus()
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(h.onCommit).toHaveBeenCalledTimes(1)
})
it('keeps validation visible and disables editing and actions while saving', () => {
  setup({ busy: true, error: '门头宽度超出所在直边' })
  expect(screen.getByRole('alert').textContent).toBe('门头宽度超出所在直边')
  expect(screen.getByRole('status').textContent).toBe('保存中')
  expect(screen.getByLabelText('总宽').matches(':disabled')).toBe(true)
  for (const button of screen.getAllByRole('button'))
    expect(button.hasAttribute('disabled')).toBe(true)
})
it('does not enable saving or undo without an applicable change', () => {
  setup({ dirty: false, canUndo: false })
  expect(screen.getByRole('status').textContent).toBe('已保存')
  expect(screen.getByRole('button', { name: '保存' }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button', { name: '撤销门头修改' }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button', { name: '取消选中门头' }).hasAttribute('disabled')).toBe(false)
})
it('accepts ceiling fields without adding domain defaults and disappears when deselected', () => {
  const h = setup()
  h.rerender(
    <HardscapePropertiesCard
      kind="ceiling"
      dirty
      canUndo
      onSave={h.onSave}
      onUndo={h.onUndo}
      onDeselect={h.onDeselect}
    >
      <HardscapeSection title="天花做法">
        <HardscapeSelectField label="做法" value="frame" onChange={h.onChoice}>
          <option value="frame">框架天花</option>
        </HardscapeSelectField>
      </HardscapeSection>
    </HardscapePropertiesCard>,
  )
  expect(screen.queryByLabelText('总宽')).toBeNull()
  expect(screen.getByRole('region', { name: '天花' })).toBeTruthy()
  h.rerender(<div />)
  expect(screen.queryByRole('region')).toBeNull()
})

it.each([
  ['mm', 10],
  ['m', 0.01],
  ['份', 1],
  ['°', 1],
] as const)('steps %s in its own unit without committing early', (unit, step) => {
  const commit = vi.fn()
  render(<HardscapeNumberField label="参数" unit={unit} value={100} step={1} onCommit={commit} />)
  const field = screen.getByRole<HTMLInputElement>('spinbutton')
  field.focus()
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  expect(field.valueAsNumber).toBeCloseTo(100 + step)
  expect(commit).not.toHaveBeenCalled()
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(commit).toHaveBeenCalledExactlyOnceWith(String(100 + step))
})
