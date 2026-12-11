import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CommitInput } from './CommitInput.tsx'

afterEach(cleanup)
function setup(props = {}) {
  const commit = vi.fn()
  const parentKey = vi.fn()
  render(
    <div onKeyDown={parentKey}>
      <CommitInput aria-label="数值" value={1703.5} step={10} onCommit={commit} {...props} />
    </div>,
  )
  const field = screen.getByRole<HTMLInputElement>('spinbutton')
  field.focus()
  const key = (key: string) => fireEvent.keyDown(field, { key })
  return { field, key, commit, parentKey }
}
it('keeps exact millimetre increments local until Enter and commits once', () => {
  const { field, key, commit, parentKey } = setup()
  expect(key('ArrowUp')).toBe(false)
  expect(field.value).toBe('1713.5')
  key('ArrowUp')
  key('ArrowDown')
  expect(field.value).toBe('1713.5')
  expect(commit).not.toHaveBeenCalled()
  expect(parentKey).not.toHaveBeenCalled()
  key('Enter')
  fireEvent.blur(field)
  expect(commit).toHaveBeenCalledExactlyOnceWith('1713.5')
})
it('preserves ten physical millimetres in metre fields without floating point drift', () => {
  const { field, key, commit } = setup({ value: 1.235, step: 0.01 })
  key('ArrowUp')
  expect(field.value).toBe('1.245')
  key('ArrowUp')
  expect(field.value).toBe('1.255')
  field.blur()
  expect(commit).toHaveBeenCalledExactlyOnceWith('1.255')
})
it('clamps arrow drafts at bounds and rejects typed out of range values', () => {
  const { field, key, commit } = setup({ value: 105, min: 100, max: 108 })
  key('ArrowUp')
  expect(field.value).toBe('108')
  key('ArrowUp')
  expect(field.value).toBe('108')
  key('ArrowDown')
  expect(field.value).toBe('100')
  fireEvent.change(field, { target: { value: '109' } })
  field.blur()
  expect(commit).not.toHaveBeenCalled()
})
it('starts an empty field from zero within its bounds and supports cancelling the draft', () => {
  const { field, key, commit } = setup({ value: null, min: 50, allowEmpty: true })
  key('ArrowUp')
  expect(field.value).toBe('50')
  key('Escape')
  expect(field.value).toBe('')
  expect(commit).not.toHaveBeenCalled()
  field.focus()
  fireEvent.change(field, { target: { value: '60' } })
  fireEvent.change(field, { target: { value: '' } })
  field.blur()
  // The original optional value was already empty.
  expect(commit).not.toHaveBeenCalled()
})
it('keeps degree, percentage and count steps explicit', () => {
  const { field, key, commit } = setup({ value: 1.2, step: 0.1 })
  key('ArrowUp')
  expect(field.value).toBe('1.3')
  field.blur()
  expect(commit).toHaveBeenCalledExactlyOnceWith('1.3')
})
it('does not step read only fields or interpret composition keys', () => {
  const { field, key, commit } = setup({ readOnly: true })
  key('ArrowUp')
  expect(field.value).toBe('1703.5')
  fireEvent.keyDown(field, { key: 'ArrowDown', isComposing: true })
  expect(field.value).toBe('1703.5')
  expect(commit).not.toHaveBeenCalled()
})
it('allows ordinary decimal typing, optional clearing and discards disallowed empty drafts', () => {
  const { field, commit } = setup({ allowEmpty: true })
  fireEvent.change(field, { target: { value: '1700.125' } })
  field.blur()
  expect(commit).toHaveBeenLastCalledWith('1700.125')
  field.focus()
  fireEvent.change(field, { target: { value: '' } })
  field.blur()
  expect(commit).toHaveBeenLastCalledWith('')
})
