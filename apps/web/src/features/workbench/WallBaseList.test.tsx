import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WallBaseList } from './WallBaseList.tsx'

const finishes = [
  { value: 'matte_white_gypsum', name: '白色磨砂石膏板', color: '#ffffff' },
  { value: 'si_aluminum', name: 'SI1.0 灰色铝塑板', color: '#888888' },
] as const

afterEach(cleanup)

it('numbers walls, defaults missing finishes without writing and keeps swatches separate from selection', () => {
  const onSelect = vi.fn()
  const onFinishChange = vi.fn()
  render(
    <WallBaseList
      walls={[{ id: 'a' }, { id: 'b', finish: 'matte_white_gypsum' as const }]}
      selectedId="b"
      defaultFinish="si_aluminum"
      finishes={finishes}
      onSelect={onSelect}
      onFinishChange={onFinishChange}
    />,
  )
  expect(screen.getByRole('button', { name: '墙面基层01' }).getAttribute('aria-pressed')).toBe(
    'false',
  )
  expect(screen.getByRole('button', { name: '墙面基层02' }).getAttribute('aria-pressed')).toBe(
    'true',
  )
  expect(onFinishChange).not.toHaveBeenCalled()
  const first = within(screen.getByRole('group', { name: '墙面基层01材质' }))
  expect(first.getByRole('button', { name: /灰色铝塑板/ }).getAttribute('aria-pressed')).toBe(
    'true',
  )
  fireEvent.click(first.getByRole('button', { name: /白色磨砂石膏板/ }))
  expect(onFinishChange).toHaveBeenCalledExactlyOnceWith('a', 'matte_white_gypsum')
  expect(onSelect).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '墙面基层02' }))
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('b')
})

it('updates the SI swatch and accessible hover names while preserving independent wall finishes', () => {
  const onFinishChange = vi.fn()
  const props = {
    walls: [{ id: 'a' }, { id: 'b', finish: 'matte_white_gypsum' as const }],
    defaultFinish: 'si_aluminum' as const,
    finishes,
    onSelect: vi.fn(),
    onFinishChange,
  }
  const { rerender } = render(<WallBaseList {...props} />)
  rerender(
    <WallBaseList
      {...props}
      finishes={[finishes[0], { value: 'si_aluminum', name: 'SI2.0 黑色铝塑板', color: '#111111' }]}
    />,
  )
  const swatch = screen.getByRole('button', { name: '墙面基层01：SI2.0 黑色铝塑板' })
  expect(swatch.title).toBe('SI2.0 黑色铝塑板')
  expect(swatch.getAttribute('aria-pressed')).toBe('true')
  expect(swatch.textContent).toBe('')
  expect(
    screen.getByRole('button', { name: '墙面基层02：白色磨砂石膏板' }).getAttribute('aria-pressed'),
  ).toBe('true')
  expect(onFinishChange).not.toHaveBeenCalled()
})
