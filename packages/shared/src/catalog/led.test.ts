import { describe, it, expect } from 'vitest'
import {
  rectangleSpace,
  LayoutSchema,
  validateLayout,
  itemsCollide,
  sameLayoutProps,
} from '../index.ts'
import { makeLed, ledFaces, baseLedFaces, ledWidth, ledMatches, pickLed } from './led.ts'
import type { Fixture } from '../schemas/layout.ts'
const space = rectangleSpace(5, 4, 3.2)
const faces = ledFaces(space, [])
const wall = faces[0]!
const fixture: Fixture = {
  id: 'base',
  kind: 'hollow_partition',
  cx: 2,
  cz: 2,
  h: 3.2,
  w: 3,
  d: 0.2,
}
describe('内嵌 LED 屏', () => {
  it('竖铺 56 块随方案保存，入口不可选', () => {
    const item = pickLed(faces, 'one', { point: [2.5, 0] })!
    expect(item.led).toMatchObject({ columns: 14, rows: 4, horizontal: false })
    expect(item.d).toBeCloseTo(0.1)
    expect(ledWidth(item.led!)).toBeCloseTo(2.24)
    const layout = LayoutSchema.parse(
      JSON.parse(JSON.stringify({ schemaVersion: 3, items: [item] })),
    )
    expect(layout.items[0]).toEqual(item)
    expect(validateLayout(space, layout)).toEqual([])
    expect(pickLed(faces, 'two', { point: [2.5, 4] })).toBeNull()
    expect(pickLed(faces, 'two', { point: [2.5, 0], onFacade: true })).toBeNull()
    expect(ledFaces(space, [], 'island')).toEqual([])
    expect(
      validateLayout({ ...space, openEdges: [{ a: [0, 0], b: [5, 0] }] }, layout)[0]?.code,
    ).toBe('item_not_in_wall')
  })
  it('横铺、整块向内取整与离地高度限制', () => {
    const item = makeLed(wall, 'two', { horizontal: true, columns: 100, rows: 100, bottom: 2 })!
    expect(item.led).toMatchObject({ columns: 15, rows: 20 })
    expect(item.elevation).toBeCloseTo(0)
    expect(item.w).toBeCloseTo(4.8)
  })
  it('转角两侧各自排整列，不使用外包框判碰撞', () => {
    const face = faces.find((f) => f.corner)!
    const item = makeLed(face, 'corner', { left: 5, columns: 12 })!
    expect(item.led!.path[1]).toEqual([5, 0])
    expect(item.led!.path[0]![0]).toBeCloseTo(4.2)
    expect(item.led!.path[2]![1]).toBeCloseTo(1.12)
    expect(itemsCollide(item, { ...item, led: undefined, cx: 4.5, cz: 0.6, w: 0.3, d: 0.1 })).toBe(
      false,
    )
    expect(itemsCollide(item, makeLed(wall, 'x', { offset: 3 })!)).toBe(true)
    expect(itemsCollide(item, makeLed(wall, 'x', { offset: 3, rows: 1, bottom: 0 })!)).toBe(false)
  })
  it('基层不足 100 mm 拒绝，斜向基层允许', () => {
    const thin = baseLedFaces({ ...fixture, d: 0.08 })
    expect(makeLed(thin[0]!, 'thin')).toBeNull()
    const runs = baseLedFaces({ ...fixture, rotation: 37 })
    const item = makeLed(runs[0]!, 'base')!
    expect(item).toBeTruthy()
    expect(ledMatches(item, runs)).toBe(true)
    expect(ledMatches(item, [])).toBe(false)
  })
  it('内外弧连续铺设，按弧长计列', () => {
    const outline = [2, 2.2].flatMap((r, k) =>
      Array.from({ length: 31 }, (_, i): [number, number] => {
        const a = ((k ? 30 - i : i) - 15) / 15
        return [(r * Math.sin(a)) / 4, (r * Math.cos(a) - 1.6) / 1.5]
      }),
    )
    const runs = baseLedFaces({ ...fixture, w: 4, d: 1.5, outline })
    expect(runs).toHaveLength(2)
    for (const [i, f] of runs.entries()) {
      const item = makeLed(f, 'arc', { columns: 100 })!
      expect(f.arc).toBe(true)
      expect(item.led!.columns).toBe(i ? 27 : 25)
      expect(ledMatches(item, runs)).toBe(true)
      for (const [x, z] of item.led!.path)
        expect(Math.hypot(x - 2, z - 0.4)).toBeCloseTo(i ? 2.2 : 2)
    }
  })
})
it('玻璃中段、完整玻璃和门洞不能铺屏，保留两侧实墙', () => {
  const solid = makeLed(wall, 'whole')!
  for (const length of [3, 5]) {
    const glass = { ...space, glassEdges: [{ a: [(5 - length) / 2, 0], b: [(5 + length) / 2, 0] }] }
    const spans = ledFaces(glass, [])
    expect(pickLed(spans, 'center', { point: [2.5, 0] })).toBeNull()
    expect(ledMatches(solid, spans)).toBe(false)
    if (length === 3)
      for (const x of [0.5, 4.5]) {
        const next = pickLed(spans, 'side', { point: [x, 0] })!
        expect(ledWidth(next.led!)).toBeCloseTo(0.96)
        expect(ledMatches(next, spans)).toBe(true)
      }
  }
  const doors = [{ fixtureId: null, edge: 0, offset: 2, width: 1 }]
  const runs = ledFaces(space, [], undefined, { doors })
  expect(pickLed(runs, 'center', { point: [2.5, 0] })).toBeNull()
  expect(ledMatches(solid, runs)).toBe(false)
  expect(pickLed(runs, 'side', { point: [0.5, 0] })!.w).toBeCloseTo(1.92)
})
it('切换 SI 时区分同位置的不同屏幕设置', () => {
  const item = makeLed(wall, 'one')!
  const layout = LayoutSchema.parse({ schemaVersion: 3, items: [item] })
  expect(
    sameLayoutProps(layout, { ...layout, items: [makeLed(wall, 'one', { horizontal: true })!] }),
  ).toBe(false)
  expect(sameLayoutProps(layout, LayoutSchema.parse(JSON.parse(JSON.stringify(layout))))).toBe(true)
})
it('门铰侧留出门扇开启包络，另一侧保留整列', () => {
  const doors = [
    { fixtureId: fixture.id, edge: 0, offset: 1, width: 1, kind: 'fire', hinge: 'left', leaves: 1 },
  ]
  const faces = ledFaces(space, [fixture], undefined, { doors })
  for (const z of [1.9, 2.1]) {
    const sides = [1, 3]
      .map((x) => pickLed(faces, 'fit', { point: [x, z], fixtureId: fixture.id })!.w)
      .sort()
    expect(sides[0]).toBeCloseTo(0.8)
    expect(sides[1]).toBeCloseTo(0.96)
  }
})
it('基层门洞两侧都避让，不能从另一面跨门', () => {
  const doors = [{ fixtureId: fixture.id, edge: 0, offset: 1, width: 1 }]
  const runs = ledFaces(space, [fixture], undefined, { doors })
  for (const z of [1.9, 2.1]) {
    expect(pickLed(runs, 'center', { point: [2, z], fixtureId: fixture.id })).toBeNull()
    const item = pickLed(runs, 'side', { point: [1, z], fixtureId: fixture.id })!
    expect(item.w).toBeCloseTo(0.96)
    expect(ledMatches(item, runs)).toBe(true)
  }
})
