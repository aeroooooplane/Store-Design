import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Fixture } from '@store/shared'
import { WallBasePropertiesCard } from './WallBasePropertiesCard.tsx'

const fixture: Fixture = {
  id: 'base-01',
  kind: 'hollow_partition',
  cx: 2,
  cz: 3,
  w: 1.4,
  d: 0.35,
  h: 2.2,
}
const editor = {
  editing: false,
  selection: null,
  points: [],
  error: '',
  onToggle: vi.fn(),
  onInsert: vi.fn(),
  onRemove: vi.fn(),
  onMove: vi.fn(),
}

describe('墙面基层紧凑参数卡', () => {
  it('显示原来的长宽、高度和中心，支持通高及材料更新', () => {
    const onPatch = vi.fn(),
      onFinish = vi.fn()
    render(
      <WallBasePropertiesCard
        fixture={fixture}
        editor={editor}
        spaceHeight={3.2}
        onPatch={onPatch}
        onFinish={onFinish}
        onRotate={vi.fn()}
        onDelete={vi.fn()}
        onDeselect={vi.fn()}
      />,
    )
    expect(screen.getByRole('spinbutton', { name: '高度' })).toHaveProperty('value', '2200')
    expect(screen.getByRole('spinbutton', { name: '中心 Y' })).toHaveProperty('value', '3000')
    fireEvent.click(screen.getByRole('button', { name: '设为通高' }))
    expect(onPatch).toHaveBeenCalledWith({ h: 3.2 })
    fireEvent.change(screen.getByRole('combobox', { name: '材质' }), {
      target: { value: 'matte_white_gypsum' },
    })
    expect(onFinish).toHaveBeenCalledWith('matte_white_gypsum')
  })

  it('保存失败时显示原因，能从选中卡片直接重试', () => {
    const retry = vi.fn()
    render(
      <WallBasePropertiesCard
        fixture={fixture}
        editor={editor}
        spaceHeight={3.2}
        onPatch={vi.fn()}
        onFinish={vi.fn()}
        onRotate={vi.fn()}
        onDelete={vi.fn()}
        onDeselect={vi.fn()}
        problem="保存失败，请重试。"
        onResolveProblem={retry}
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('保存失败')
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
