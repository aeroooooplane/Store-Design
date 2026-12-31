import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rectangleSpace, rotatedFootprint, type Layout } from '@store/shared'
import { makeAsset } from '../../test-utils/factories.ts'
import { PlanView } from './PlanView.tsx'
import { standaloneSvg } from './plan-export.ts'
import { planSymbolUrl } from './plan-symbols.ts'
import trainingSvg from './seating-thumbnails/si1-stool-set.svg?raw'
import letterSvg from './seating-thumbnails/si2-stool-set.svg?raw'

const original = {
  fileId: '00000000-0000-4000-8000-000000000001',
  url: '/old-stool.svg',
  bytes: 100,
}
describe.each([
  {
    name: '培训坐凳',
    id: 'asset-569180',
    single: 'asset-90000002',
    siFamily: 'SI1.0',
    footprint: { w: 1.25, d: 1.261, h: 0.35 },
    sha256: '294dd630f0d68c9e16109783f1a1fa8752b9a97f7089e058e68eb26af23887ee',
    svg: trainingSvg,
    side: 450,
    x: 800,
    y: 811,
    center: '-625 -630.5',
  },
  {
    name: '字母凳',
    id: 'asset-15903874',
    single: 'asset-90000005',
    siFamily: 'SI2.0',
    footprint: { w: 1.301, d: 1.1, h: 0.45 },
    sha256: '5672b744b9ab37a6b8da61e5762c56ba053077fb80c24490857f0e92ef4dd4d4',
    svg: letterSvg,
    side: 451,
    x: 850,
    y: 649,
    center: '-650.5 -550',
  },
] as const)(
  '$name组合',
  ({ id, name, single, siFamily, footprint, sha256, svg, side, x, y, center }) => {
    const group = makeAsset({
      id,
      name,
      variant: '4件组合',
      function: 'seating',
      siFamily,
      front: 'any',
      footprint,
      planSymbol: { ...original, sha256 },
    })
    afterEach(() => {
      cleanup()
      vi.unstubAllGlobals()
    })

    it('只修正组合的旧版单凳图，单张和新版图仍用原绑定', () => {
      expect(planSymbolUrl(group)).toBeTruthy()
      expect(planSymbolUrl(group)).not.toBe(original.url)
      expect(planSymbolUrl({ ...group, id: single })).toBe(original.url)
      expect(planSymbolUrl({ ...group, planSymbol: { ...original, sha256: '1'.repeat(64) } })).toBe(
        original.url,
      )
    })

    it.each([0, 90, 35, 180, 270])(
      '组合旋转 %s 度后平面和导出仍是同一组四张凳子',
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
          const seats = view.querySelectorAll(`rect[width="${side}"][height="${side}"]`)
          expect(Array.from(seats, (s) => [s.getAttribute('x'), s.getAttribute('y')])).toEqual([
            ['0', '0'],
            [String(x), '0'],
            ['0', String(y)],
            [String(x), String(y)],
          ])
          const transforms = new Set(
            Array.from(seats, (s) => s.closest('g[transform]')?.getAttribute('transform')),
          )
          expect([...transforms]).toEqual([
            `translate(3 2) rotate(${rotation}) scale(0.001) translate(${center})`,
          ])
        }
      },
    )
  },
)
