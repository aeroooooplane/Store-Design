import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { rectangleSpace } from '@store/shared'
import type { Asset, Layout } from '@store/shared'
import { PlanView } from './PlanView.tsx'
import { standaloneSvg } from './plan-export.ts'
import svg from './si1-island.svg?raw'
import { planSymbolUrl } from './plan-symbols.ts'

const asset: Asset = {
  id: 'asset-408124',
  name: '1.8米普通中岛桌',
  standardName: '1800mm普通中岛桌',
  variant: '产品陈列A',
  materialCategory: '软装物料',
  siFamily: 'SI1.0',
  category: '软装道具',
  function: 'island_table',
  installation: 'floor',
  footprint: { w: 1, d: 1.8, h: 1.327 },
  footprintSource: 'glb',
  extent: null,
  front: 'any',
  staffSide: null,
  facingConfidence: 'high',
  placeable: true,
  retired: false,
  judgment: null,
  glb: null,
  whiteGlb: null,
  finishGlb: null,
  market: null,
  otherMarketGlb: null,
  preview: null,
  productImage: null,
  productImageMatch: null,
  planSymbol: {
    fileId: '00000000-0000-4000-8000-000000000001',
    url: '/si1-orientation.svg',
    bytes: 100,
    sha256: '047f628a1a5028608c8053dc8291472ed6d2c78f66bbc9a8442bebbdd42bae34',
  },
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('仅两款旧图例使用校正版，资源更新后回到目录图例', () => {
  const original = asset.planSymbol!
  expect(planSymbolUrl(asset)).toBeTruthy()
  expect(planSymbolUrl(asset)).not.toBe(original.url)
  expect(planSymbolUrl({ ...asset, id: 'asset-408125' })).toBe(planSymbolUrl(asset))
  expect(planSymbolUrl({ ...asset, id: 'asset-24312623' })).toBe(original.url)
  expect(planSymbolUrl({ ...asset, planSymbol: { ...original, sha256: '1'.repeat(64) } })).toBe(
    original.url,
  )
})

it.each([0, 90, 180, 270, 35])(
  'SI1.0图纸按绑定校正180度，保留摆放角度%s及导出朝向',
  async (rotation) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(svg)),
    )
    const layout: Layout = {
      schemaVersion: 3,
      planning: null,
      items: [
        {
          id: 'table',
          assetId: asset.id,
          function: 'island_table',
          name: asset.name,
          cx: 3,
          cz: 2,
          rotation,
          w: 1,
          d: 1.8,
          h: 1.327,
          locked: false,
          placeholder: false,
        },
      ],
    }
    const before = structuredClone(layout)
    const { container } = render(
      <PlanView
        space={rectangleSpace(8, 6, 3)}
        layout={layout}
        assets={new Map([[asset.id, asset]])}
        title="平面"
      />,
    )
    const transform = `translate(3 2) rotate(${rotation + 270}) scale(0.001) translate(-900 -500)`
    await waitFor(() =>
      expect(container.querySelector('.plan-symbol')?.getAttribute('transform')).toBe(transform),
    )
    const output = standaloneSvg(container.querySelector('svg')!, 4000)
    expect(output).toContain(`transform="${transform}"`)
    const exported = new DOMParser().parseFromString(output, 'text/html')
    for (const y of [120, 660]) {
      const row = exported.querySelectorAll(`rect[y="${y}"][width="370"][height="220"]`)
      expect(Array.from(row, (tray) => Number(tray.getAttribute('x')))).toEqual([115, 565, 1015])
    }
    expect(output).toContain('translate(1465 685) rotate(-90)')
    expect(layout).toEqual(before)
  },
)

it('其他模型即便复用同一图例仍保持原有朝向', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(svg)),
  )
  const other = { ...asset, id: 'asset-24312623', siFamily: 'SI2.0' }
  const layout: Layout = {
    schemaVersion: 3,
    planning: null,
    items: [
      {
        id: 'other',
        assetId: other.id,
        function: 'island_table',
        name: other.name,
        cx: 3,
        cz: 2,
        rotation: 90,
        w: 1.8,
        d: 1,
        h: 1.327,
        locked: false,
        placeholder: false,
      },
    ],
  }
  const { container } = render(
    <PlanView
      space={rectangleSpace(8, 6, 3)}
      layout={layout}
      assets={new Map([[other.id, other]])}
      title="平面"
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.plan-symbol')?.getAttribute('transform')).toBe(
      'translate(3 2) rotate(180) scale(0.001) translate(-900 -500)',
    ),
  )
})
