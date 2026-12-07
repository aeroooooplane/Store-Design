import { useState } from 'react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { DisplayTaskStateSchema, planTaskTables } from '@store/shared'
import type { DisplayRules, DisplayRulesView } from '@store/shared'
import { DisplayCanvas } from './DisplayCanvas.tsx'
import { UnitPicker } from './UnitPicker.tsx'
import { SlotTable } from './SlotTable.tsx'
import { DisplaySettings } from './DisplaySettings.tsx'
import { PptViewsSelect } from './PptViewsSelect.tsx'
import { MarkedPicture } from './MarkedPicture.tsx'

vi.mock('./table3d/Table3DCard.tsx', () => ({
  Table3DCard: () => <canvas aria-label="单桌三维测试" />,
}))
beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const rules: DisplayRules = {
  version: '2026-12-04',
  source: '',
  notes: [],
  products: [],
  trays: [],
  modules: [],
  seatModules: [],
  photos: [],
  expected: [],
  units: [
    { id: 'a', label: '原款', products: [], tray: 't' },
    { id: 'b', label: '新品', products: [], tray: 't' },
  ],
  layouts: [1, 2].map((n) => ({
    tables: 2 as const,
    market: 'any' as const,
    orientation: 'landscape' as const,
    seat: `2-${n}`,
    slots: ['T1', 'T2', 'T3', 'B1', 'B2', 'B3', 'E'].map((slot) => ({
      slot,
      unit: 'a',
      hero: slot === 'B2',
    })),
  })),
}
it('直接点击小图交换主次，保留图片挂载；点击编号只选桌', () => {
  const selected = vi.fn()
  const plan = (
    <div>
      平面内容
      <button type="button" onClick={selected}>
        编号A
      </button>
    </div>
  )
  render(<DisplayCanvas title="门店" hasPicture plan={plan} picture={<p>效果内容</p>} />)
  const node = screen.getByText('平面内容')
  expect(document.querySelector('.display-primary')?.textContent).toBe('效果内容')
  fireEvent.click(screen.getByRole('button', { name: '点击小图切换到平面图' }))
  expect(document.querySelector('.display-primary')?.contains(node)).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '编号A' }))
  expect(selected).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: '点击小图切换到效果图' }))
  expect(screen.getByText('平面内容')).toBe(node)
})
it('没有效果图先显示平面，嵌入项目时不新增标题或工具横栏', () => {
  render(
    <DisplayCanvas
      embedded
      title="不额外显示"
      hasPicture={false}
      plan={<p>平面</p>}
      picture={<p>暂无效果</p>}
    />,
  )
  expect(screen.queryByText('不额外显示')).toBeNull()
  expect(screen.queryByRole('group', { name: '展陈视图' })).toBeNull()
  expect(document.querySelector('.display-primary')?.textContent).toBe('平面')
})
it('只显示选中桌，替换保存精确托盘且保留另一桌修改；切桌收起原位选择器', () => {
  const changes = vi.fn()
  const modelHost = document.createElement('div')
  function Harness() {
    const [id, setId] = useState('a')
    const [state, setState] = useState(
      DisplayTaskStateSchema.parse({
        tables: [
          { id: 'a', kind: 'island', x: 0.2, y: 0.2, w: 0.2, h: 0.1, render: null, label: null },
          { id: 'b', kind: 'island', x: 0.7, y: 0.7, w: 0.2, h: 0.1, render: null, label: null },
        ],
        edits: { orientation: 'landscape', landscapeEnd: 'right', slots: { b: { T2: 'b' } } },
      }),
    )
    const tables = planTaskTables(rules, {
      market: 'domestic',
      siStyle: 'SI1.0',
      plan: { width: 800, height: 600 },
      state,
    })
    return (
      <SlotTable
        compact
        modelHost={modelHost}
        rules={rules}
        photos={[]}
        si="SI1.0"
        tables={tables}
        selectedId={id}
        onSelect={setId}
        edits={state.edits}
        onChange={(edits) => {
          changes(edits)
          setState({ ...state, edits })
        }}
      />
    )
  }
  render(<Harness />)
  expect(modelHost.querySelectorAll('canvas')).toHaveLength(1)
  expect(screen.queryByLabelText('单桌三维测试')).toBeNull()
  const cell = screen
    .getAllByRole('button')
    .find((b) => b.getAttribute('aria-label')?.includes(' T1：'))!
  cell.focus()
  fireEvent.click(cell)
  const picker = screen.getByRole('dialog')
  expect(picker.classList.contains('unit-picker-contained')).toBe(true)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '新品' } })
  fireEvent.click(within(picker).getByRole('button', { name: '新品' }))
  expect(changes.mock.calls[0]?.[0].slots).toEqual({ a: { T1: 'b' }, b: { T2: 'b' } })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(cell)
  fireEvent.click(
    within(screen.getByRole('group', { name: '选择陈列桌位' }))
      .getAllByRole('button')
      .find((b) => b.getAttribute('aria-pressed') === 'false')!,
  )
  expect(screen.queryByRole('dialog')).toBeNull()
})
it('满铺裁切坐标按原图换算，缩略 contain 也映射到图内而非留白', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return {
      x: parseFloat(this.style.left) || 0,
      y: parseFloat(this.style.top) || 0,
      left: parseFloat(this.style.left) || 0,
      top: parseFloat(this.style.top) || 0,
      width: parseFloat(this.style.width) || 300,
      height: parseFloat(this.style.height) || 300,
      right: 0,
      bottom: 0,
      toJSON: () => ({}),
    }
  })
  const onPick = vi.fn()
  const view = render(
    <MarkedPicture fit="cover" src="/picture" alt="标记图" marks={[]} onPick={onPick} />,
  )
  const img = screen.getByRole('img')
  Object.defineProperties(img, { naturalWidth: { value: 600 }, naturalHeight: { value: 300 } })
  fireEvent.load(img)
  expect(document.querySelector<HTMLElement>('.marked-picture-content')?.style.left).toBe('-150px')
  fireEvent.click(img, { clientX: 300, clientY: 150 })
  expect(onPick).toHaveBeenLastCalledWith(0.75, 0.5)
  view.rerender(
    <MarkedPicture fit="contain" src="/picture" alt="标记图" marks={[]} onPick={onPick} />,
  )
  expect(document.querySelector<HTMLElement>('.marked-picture-content')?.style.top).toBe('84px')
  fireEvent.click(img, { clientX: 150, clientY: 150 })
  expect(onPick).toHaveBeenLastCalledWith(0.5, 0.5)
})

it('满铺默认不变，可查看完整效果图访问边缘编号，切换不修改标记坐标', () => {
  const onPick = vi.fn()
  render(
    <DisplayCanvas
      embedded
      title="门店"
      hasPicture
      plan={<p>平面</p>}
      picture={
        <MarkedPicture
          fit="cover"
          src="/edge"
          alt="边缘标记图"
          marks={[{ id: 'edge', label: '边缘桌', x: 0.01, y: 0.5 }]}
          onPick={onPick}
        />
      }
    />,
  )
  expect(document.querySelector('.marked-picture-cover')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '完整图' }))
  expect(document.querySelector('.marked-picture-contain')).toBeTruthy()
  expect(screen.getByRole('button', { name: '边缘桌' }).style.left).toBe('1%')
  fireEvent.click(screen.getByRole('button', { name: '满铺显示' }))
  expect(document.querySelector('.marked-picture-cover')).toBeTruthy()
  expect(onPick).not.toHaveBeenCalled()
})

it('导出页型短名称仍映射既有值', () => {
  const change = vi.fn()
  render(<PptViewsSelect value="both" onChange={change} />)
  const select = screen.getByRole('combobox', { name: '导出' })
  expect(
    within(select)
      .getAllByRole('option')
      .map((option) => [option.textContent, option.getAttribute('value')]),
  ).toEqual([
    ['平面+三维', 'both'],
    ['三维', '3d'],
    ['平面', 'plan'],
  ])
  fireEvent.change(select, { target: { value: 'plan' } })
  expect(change).toHaveBeenCalledWith('plan')
  fireEvent.change(select, { target: { value: '3d' } })
  expect(change).toHaveBeenLastCalledWith('3d')
})

it.each(['landscape', 'portrait'] as const)(
  '旧自动方向显示实际 %s，手动切换保留其余编辑',
  (inferred) => {
    const edits = DisplayTaskStateSchema.parse({}).edits
    const change = vi.fn()
    render(
      <DisplaySettings
        view={
          { version: rules.version, rules, photos: [], versions: [] } as unknown as DisplayRulesView
        }
        edits={edits}
        inferredOrientation={inferred}
        onChange={change}
        onVersion={() => {}}
      />,
    )
    const group = screen.getByRole('group', { name: '统一陈列方向' })
    expect(within(group).queryByRole('button', { name: '自动' })).toBeNull()
    expect(
      within(group)
        .getByRole('button', { name: inferred === 'portrait' ? '竖版' : '横版' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(screen.queryByRole('group', { name: '统一横版端头' }) !== null).toBe(
      inferred === 'landscape',
    )
    fireEvent.click(
      within(group).getByRole('button', { name: inferred === 'portrait' ? '横版' : '竖版' }),
    )
    expect(change).toHaveBeenCalledWith({
      ...edits,
      orientation: inferred === 'portrait' ? 'landscape' : 'portrait',
    })
  },
)

it('紧凑选款的搜索与图标关闭同组，关闭后恢复原托盘焦点', () => {
  function Harness() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          更换托盘
        </button>
        {open && (
          <UnitPicker
            contained
            rules={{
              ...rules,
              units: [
                ...rules.units,
                { id: 'Flow2', label: 'Flow 2 & Pro 展示组合', products: [], tray: 't' },
              ],
            }}
            photos={[]}
            si="SI1.0"
            target={{ title: 'A桌 T1', slot: 'T1', current: 'a', at: { x: 0, y: 0 } }}
            onPick={() => setOpen(false)}
            onClose={() => setOpen(false)}
          />
        )}
      </>
    )
  }
  render(<Harness />)
  const trigger = screen.getByRole('button', { name: '更换托盘' })
  trigger.focus()
  fireEvent.click(trigger)
  const search = screen.getByRole('searchbox', { name: '搜索陈列产品' })
  expect(document.activeElement).toBe(search)
  fireEvent.change(search, { target: { value: '新品' } })
  expect(screen.getByRole('button', { name: '新品' })).toBeTruthy()
  for (const value of ['Flow2/Pro', '展示组合']) {
    fireEvent.change(search, { target: { value } })
    expect(screen.getByRole('button', { name: 'Flow2/Pro' }).getAttribute('title')).toContain(
      'Flow 2 & Pro 展示组合',
    )
  }
  const close = screen.getByRole('button', { name: '关闭产品选择' })
  expect(close.parentElement).toBe(search.parentElement)
  fireEvent.click(close)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
