import { describe, it, expect } from 'vitest'
import { rectangleSpace, LayoutSchema, validateLayout, itemsCollide } from '../index.ts'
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
