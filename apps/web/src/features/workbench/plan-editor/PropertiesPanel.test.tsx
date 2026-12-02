import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Fixture, LayoutItem, Space } from '@store/shared'
import { afterEach, expect, it, vi } from 'vitest'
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
  })
  const length = screen.getByRole<HTMLInputElement>('spinbutton', { name: '长度' })
  fireEvent.change(length, { target: { value: '' } })
  fireEvent.blur(length)
  expect(length.value).toBe('2000')
  expect(dispatch).toHaveBeenCalledTimes(1)
})
