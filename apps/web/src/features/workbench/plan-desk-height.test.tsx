import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { rectangleSpace, deliveryLegend, modelDisplayHeight } from '@store/shared'
import type { ItemFunction, LayoutItem } from '@store/shared'
import { makeAsset } from '../../test-utils/factories.ts'
import { ModelPicker } from './ModelPicker.tsx'
import { PlanView } from './PlanView.tsx'
import { standaloneSvg } from './plan-export.ts'

afterEach(cleanup)
it.each([
  ['408124', 'island_table', 1.327, 0.9],
  ['41053706', 'island_table', 1.164, 0.9],
  ['1788391', 'unboxing_table', 0.907, 0.9],
  ['90000612', 'unboxing_table', 0.902, 0.9],
  ['24432224', 'cashier', 1.205, 0.9],
  ['90000609', 'cashier', 1.289, 0.9],
  ['37747692', 'display_stand', 1.28, 0.9],
  ['16510684', 'display_stand', 0.921, 0.9],
  ['34320268', 'side_cabinet', 1.214, 0.9],
  ['752992', 'storage', 1.214, 0.9],
  ['28192911', 'side_cabinet', 1.3, 1.3],
  ['36887885', 'accessory_cabinet', 2.425, 2.425],
  ['569180', 'seating', 0.35, 0.35],
  ['2587726', 'screen', 1.65, 1.65],
] as [string, ItemFunction, number, number][])(
  '模型 %s 的标注和图例使用台面或真实高度，不改原始尺寸',
  (number, fn, h, expected) => {
    const asset = makeAsset({
      id: 'asset-' + number,
      function: fn,
      footprint: { w: 1.8, d: 0.6, h },
    })
    const item: LayoutItem = {
      id: 'a',
      assetId: asset.id,
      function: fn,
      name: '历史记录',
      w: 0.6,
      d: 1.8,
      h,
      rotation: 90,
      cx: 3,
      cz: 2,
      locked: false,
      placeholder: false,
    }
    const copy = structuredClone({ asset, item })
    const legend = deliveryLegend([item, { ...item, id: 'b' }], new Map([[asset.id, asset]]))
    expect(legend.entries).toMatchObject([{ count: 2, size: { w: 1.8, d: 0.6, h: expected } }])
    expect(modelDisplayHeight(asset)).toBe(expected)
    expect(modelDisplayHeight(item)).toBe(expected)
    expect({ asset, item }).toEqual(copy)
  },
)
it('列表、平面、悬停、独立图纸均显示 900，保留三维与存档 1327', () => {
  const a = makeAsset({ id: 'asset-408124', footprint: { w: 1, d: 1.8, h: 1.327 } })
  const item: LayoutItem = {
    id: 't',
    assetId: a.id,
    name: a.name,
    function: a.function,
    ...a.footprint,
    rotation: 0,
    cx: 3,
    cz: 2,
    locked: false,
    placeholder: false,
  }
  const { container } = render(
    <>
      <ModelPicker assets={[a]} siStyle="SI1.0" onPick={vi.fn()} />
      <PlanView
        title="图纸"
        space={rectangleSpace(6, 4, 3)}
        layout={{ schemaVersion: 3, planning: null, items: [item] }}
      />
    </>,
  )
  expect(screen.getByText('1000 × 1800 × 900 mm')).toBeTruthy()
  expect(screen.getByText('H900')).toBeTruthy()
  expect(standaloneSvg(container.querySelector('svg.plan')!, 1800)).toContain('H900')
  fireEvent.pointerOver(container.querySelector('[data-item-id="t"]')!)
  expect(screen.getByRole('tooltip').textContent).toContain('1000 × 1800 × 900 mm')
  expect(item.h).toBe(1.327)
  expect(a.footprint.h).toBe(1.327)
  expect(modelDisplayHeight({ ...item, placeholder: true })).toBe(1.327)
})
