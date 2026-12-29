import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { rectangleSpace, rotatedFootprint, type Layout } from '@store/shared'
import { makeAsset } from '../../test-utils/factories.ts'
import { PlanView } from './PlanView.tsx'
import { standaloneSvg } from './plan-export.ts'
import { planSymbolUrl } from './plan-symbols.ts'
import svg from './seating-thumbnails/si2-stool-set.svg?raw'

const original = {
  fileId: '00000000-0000-4000-8000-000000000001',
  sha256: '5672b744b9ab37a6b8da61e5762c56ba053077fb80c24490857f0e92ef4dd4d4',
  url: '/old-stool.svg',
  bytes: 100,
}
const group = makeAsset({
  id: 'asset-15903874',
  name: '字母凳',
  variant: '4件组合',
  function: 'seating',
  siFamily: 'SI2.0',
  front: 'any',
  footprint: { w: 1.301, d: 1.1, h: 0.45 },
  planSymbol: original,
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('只修正字母凳组合的旧版单凳图，单张和新版图仍用原绑定', () => {
  expect(planSymbolUrl(group)).toBeTruthy()
  expect(planSymbolUrl(group)).not.toBe(original.url)
  expect(planSymbolUrl({ ...group, id: 'asset-90000005' })).toBe(original.url)
  expect(planSymbolUrl({ ...group, planSymbol: { ...original, sha256: '1'.repeat(64) } })).toBe(
    original.url,
  )
})

it.each([0, 90, 35, 180, 270])(
  '字母凳组合旋转 %s 度后平面和导出仍是同一组四张凳子',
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
          id: 'set',
          name: group.name,
          assetId: group.id,
          function: group.function,
          cx: 3,
          cz: 2,
          rotation,
          ...rotatedFootprint(group, rotation),
          locked: false,
          placeholder: false,
        },
      ],
    }
    const { container } = render(
      <PlanView
        title="平面"
        space={rectangleSpace(8, 6, 3)}
        layout={layout}
        assets={new Map([[group.id, group]])}
      />,
    )
    await waitFor(() => expect(container.querySelectorAll('.plan-symbol')).toHaveLength(1))
    const exported = new DOMParser().parseFromString(
      standaloneSvg(container.querySelector('svg')!, 4000),
      'text/html',
    )
    for (const view of [container, exported]) {
      const seats = view.querySelectorAll('rect[width="451"][height="451"]')
      expect(Array.from(seats, (s) => [s.getAttribute('x'), s.getAttribute('y')])).toEqual([
        ['0', '0'],
        ['850', '0'],
        ['0', '649'],
        ['850', '649'],
      ])
      const transforms = new Set(
        Array.from(seats, (s) => s.closest('g[transform]')?.getAttribute('transform')),
      )
      expect([...transforms]).toEqual([
        `translate(3 2) rotate(${rotation}) scale(0.001) translate(-650.5 -550)`,
      ])
    }
  },
)
