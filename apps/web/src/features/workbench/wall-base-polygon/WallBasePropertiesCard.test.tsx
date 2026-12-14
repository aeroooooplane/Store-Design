import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Fixture } from '@store/shared'
import { WallBasePropertiesCard } from './WallBasePropertiesCard.tsx'

afterEach(cleanup)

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
  edge: 0,
  orth: false,
  lock: false,
  onOrth: vi.fn(),
  onLock: vi.fn(),
  onEdge: vi.fn(),
  onAngle: vi.fn(),
}

describe('墙面基层紧凑参数卡', () => {
  it('显示长宽、高度并隐藏中心，支持通高及材料更新', () => {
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
    expect(screen.queryByRole('spinbutton', { name: '中心 Y' })).toBeNull()
    expect(screen.getByRole('spinbutton', { name: '宽度' })).toHaveProperty('value', '350')
    fireEvent.click(screen.getByRole('button', { name: '设为通高' }))
    expect(onPatch).toHaveBeenCalledWith({ h: 3.2 })
    fireEvent.click(screen.getByRole('button', { name: '白色磨砂石膏板' }))
    expect(onFinish).toHaveBeenCalledWith('matte_white_gypsum')
  })

  it('竖向矩形的长边可交换，手动设置的矮墙高度可恢复', () => {
    const onPatch = vi.fn()
    const props = {
      editor,
      spaceHeight: 3.2,
      onPatch,
      onFinish: vi.fn(),
      onRotate: vi.fn(),
      onDelete: vi.fn(),
      onDeselect: vi.fn(),
    }
    const { rerender } = render(
      <WallBasePropertiesCard {...props} fixture={{ ...fixture, d: 2 }} />,
    )
    const length = screen.getByRole('spinbutton', { name: '长度' })
    expect(length).toHaveProperty('value', '2000')
    fireEvent.change(length, { target: { value: '900' } })
    fireEvent.blur(length)
    expect(onPatch).toHaveBeenCalledWith({ d: 0.9 })
    fireEvent.click(screen.getByRole('button', { name: '设为通高' }))
    rerender(<WallBasePropertiesCard {...props} fixture={{ ...fixture, d: 0.9, h: 3.2 }} />)
    expect(screen.getByRole('spinbutton', { name: '长度' })).toHaveProperty('value', '1400')
    fireEvent.click(screen.getByRole('button', { name: '设为矮墙' }))
    expect(onPatch).toHaveBeenLastCalledWith({ h: 2.2 })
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
