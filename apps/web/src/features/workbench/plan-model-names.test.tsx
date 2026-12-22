import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { deliveryLegend, rectangleSpace } from '@store/shared'
import type { Layout, Market, SiStyle } from '@store/shared'
import { makeAsset } from '../../test-utils/factories.ts'
import { pickableSections } from './ModelPicker.tsx'
import { PlanView } from './PlanView.tsx'
import { standaloneSvg } from './plan-export.ts'

afterEach(cleanup)

it.each([
  ['SI1.0', 'domestic'],
  ['SI1.0', 'overseas'],
  ['SI2.0', 'domestic'],
  ['SI2.0', 'overseas'],
] as [SiStyle, Market][])('%s %s 的平面、悬停、SVG 与交付图例按列表命名', (si, market) => {
  const si1 = si === 'SI1.0'
  const catalog = [
    makeAsset({
      id: si1 ? 'asset-2360478' : 'asset-90000613',
      name: '收银边柜',
      siFamily: si,
      function: 'cashier',
    }),
    makeAsset({
      id: si1 ? 'asset-569180' : 'asset-15903874',
      name: '凳子',
      siFamily: si,
      function: 'seating',
    }),
    makeAsset({
      id: 'asset-33868330',
      name: '原始字标',
      category: '品牌标识',
      function: 'signage',
    }),
    makeAsset({
      id: 'asset-11479197',
      name: '75寸横屏广告机',
      category: '信息化物料',
      function: 'screen',
    }),
    makeAsset({ id: 'asset-9999', name: '保留名称 · 变体', siFamily: si }),
  ]
  const assets = new Map(catalog.map((a) => [a.id, a]))
  const names = new Map(
    pickableSections(catalog, si, market)
      .flatMap((s) => s.assets)
      .map((a) => [a.id, a.name]),
  )
  expect(names.size).toBe(catalog.length)
  expect(names.get('asset-33868330')).toBe(
    market === 'domestic' ? '影石 Insta360 始于敢想' : 'Insta360 Think Bold',
  )
  const layout: Layout = {
    schemaVersion: 3,
    planning: null,
    items: catalog.map((asset, i) => ({
      id: 'item' + i,
      assetId: asset.id,
      name: '旧方案名称',
      function: asset.function,
      cx: 2 + i * 3,
      cz: 2,
      rotation: 0,
      ...asset.footprint,
      locked: false,
      placeholder: false,
    })),
  }
  const before = structuredClone(layout)
  const legend = deliveryLegend(layout.items, assets, market)
  const { container } = render(
    <PlanView
      space={rectangleSpace(18, 5, 3)}
      layout={layout}
      market={market}
      assets={assets}
      title="平面"
    />,
  )
  const svg = standaloneSvg(container.querySelector('svg')!, 1800)
  for (const item of layout.items) {
    const name = names.get(item.assetId!)!
    const row = container.querySelector(`[data-item-id="${item.id}"]`)!
    expect(row.querySelector('.plan-label')?.textContent).toContain(name)
    expect(svg).toContain(name)
    fireEvent.pointerOver(row)
    expect(screen.getByRole('tooltip').querySelector('b')?.textContent).toBe(name)
    expect(legend.entries[legend.numbers[item.id]! - 1]).toMatchObject({
      assetId: item.assetId,
      name,
    })
  }
  expect(layout).toEqual(before)
})
