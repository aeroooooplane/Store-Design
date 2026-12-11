import { describe, expect, it } from 'vitest'
import { exteriorFacadeSpan } from '../facade/geometry.ts'
import type { Facade } from '../schemas/facade.ts'
import { LayoutSchema, validateLayout } from '../schemas/layout.ts'
import type { LayoutItem } from '../schemas/layout.ts'
import { rectangleSpace } from '../schemas/space.ts'
import type { Space } from '../schemas/space.ts'
import { hasFacadeMount, resolveFacadeMounts, snapLogoToFacade } from './facade.ts'

const facade: Facade = {
  a: [0, 4],
  b: [6, 4],
  openingWidth: 6,
  clearHeight: 2.5,
  fasciaHeight: 0.7,
  screenInset: 0.05,
}
const space: Space = { ...rectangleSpace(6, 4, 3.2), facade }
const logo: LayoutItem = {
  id: 'logo',
  assetId: null,
  name: '附加字标',
  function: 'signage',
  cx: 3,
  cz: 3,
  w: 0.7,
  d: 0.04,
  h: 0.25,
  mount: 'wall',
  rotation: 0,
  placeholder: true,
  locked: false,
}

describe('门头外表面上的外加 LOGO', () => {
  it('旧门头按 200 mm，贴合后保留切向位置、朝向与安装高度', () => {
    expect(exteriorFacadeSpan(space, facade)).toEqual({ a: [0, 4.2], b: [6, 4.2] })
    const placed = snapLogoToFacade(logo, space, { point: [3, 4.2] }, '+Z', 0.035)!
    expect(placed).toMatchObject({ cx: 3, cz: 4.22, rotation: 0, elevation: 2.725 })
    const layout = LayoutSchema.parse({
      schemaVersion: 3,
      items: [placed, { ...logo, id: 'free' }],
    })
    const next = { ...space, facade: { ...facade, thickness: 0.35 } }
    const moved = resolveFacadeMounts(layout, next)
    expect(moved.items[0]).toEqual({ ...placed, cz: 4.37 })
    expect(moved.items[1]).toEqual(layout.items[1])
    expect(resolveFacadeMounts(moved, next)).toBe(moved)
    expect(resolveFacadeMounts(moved, space).items[0]).toEqual(placed)
    expect(hasFacadeMount(moved.items[0]!, next)).toBe(true)
    const thickest = { ...space, facade: { ...facade, thickness: 1 } }
    expect(
      validateLayout(thickest, layout).filter((issue) => issue.itemIds?.includes(logo.id)),
    ).toEqual([])
    expect(validateLayout(next, moved).filter((issue) => issue.itemIds?.includes(logo.id))).toEqual(
      [],
    )
  })

  it('拒绝在净通行口或朝内侧误吸附，容许在实际外侧内退饰面落点放置', () => {
    expect(snapLogoToFacade(logo, space, { point: [3, 4.2], height: 1.5 }, '+Z', 0.035)).toBeNull()
    expect(
      snapLogoToFacade(logo, space, { point: [3, 4.2], normal: [0, -1] }, '+Z', 0.035),
    ).toBeNull()
    const placed = snapLogoToFacade(
      logo,
      space,
      { point: [3, 4.15], normal: [0, 1], height: 2.85, onFacade: true },
      '+Z',
      0.035,
    )!
    expect(placed).toMatchObject({ cz: 4.17, facadeMount: { recess: 0.05 } })
    expect(
      resolveFacadeMounts(LayoutSchema.parse({ schemaVersion: 3, items: [placed] }), {
        ...space,
        facade: { ...facade, thickness: 0.3 },
      }).items[0]?.cz,
    ).toBe(4.27)
  })

  it('在同一门头侧框横拖时保持原安装高度', () => {
    const room = { ...space, facade: { ...facade, openingWidth: 4 } }
    const placed = snapLogoToFacade(
      { ...logo, w: 0.45 },
      room,
      { point: [0.5, 4.2], height: 1.5, normal: [0, 1], onFacade: true },
      '+Z',
      0.035,
    )!
    const moved = snapLogoToFacade(placed, room, { point: [0.6, 4.22] }, '+Z', 0.3)
    expect(moved).toMatchObject({ cx: 0.6, cz: 4.22, elevation: placed.elevation })
  })

  it('转角两面分别随各自厚度变化', () => {
    const a = { ...facade, logo: true }
    const b = {
      ...a,
      a: [6, 4] as [number, number],
      b: [6, 0] as [number, number],
      openingWidth: 4,
    }
    const room: Space = {
      ...space,
      openEdges: [{ a: [6, 4], b: [6, 0] }],
      facade: { kind: 'corner', faces: [a, b] },
    }
    const front = snapLogoToFacade(logo, room, { point: [3, 4.2] }, '+Z', 0.035)!
    const side = snapLogoToFacade({ ...logo, id: 'side' }, room, { point: [6.2, 2] }, '+Z', 0.035)!
    const moved = resolveFacadeMounts(
      LayoutSchema.parse({ schemaVersion: 3, items: [front, side] }),
      {
        ...room,
        facade: { kind: 'corner', faces: [{ ...a, thickness: 0.3 }, b] },
      },
    )
    expect(moved.items[0]?.cz).toBe(4.32)
    expect(moved.items[1]).toEqual(side)
    expect(side).toMatchObject({ cx: 6.22, cz: 2, rotation: 270 })
  })
})
