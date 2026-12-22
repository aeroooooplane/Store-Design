import { describe, expect, it, vi } from 'vitest'
import { rectangleSpace } from '@store/shared'
import type { Fixture, LayoutItem } from '@store/shared'
import { divideWall } from './wall-seam-rules.ts'
import type { Panel } from './wall-seam-rules.ts'
import { SeamPlanner } from './wall-seam-plan.ts'
import type { SeamInput } from './wall-seam-plan.ts'
import { WallSeamLayer } from './wall-seam-layer.ts'

const brand: Panel = { kind: 'brand', start: 1.8, end: 3, bottom: 1.8, top: 2.15 }
const mm = (cuts: { at: number }[]) => cuts.map((c) => Math.round(c.at * 1000))
const si2 = (modules: Panel[], width = 4.8) => divideWall('SI2.0', width, 3.2, modules)
const space = rectangleSpace(4.8, 4, 3.2)
const cabinet: LayoutItem = {
  id: 'cab',
  assetId: null,
  function: 'accessory_cabinet',
  name: '配件柜',
  rotation: 0,
  w: 2.4,
  d: 0.54,
  h: 2.4,
  cx: 2.4,
  cz: 0.27,
  locked: false,
  placeholder: false,
}
const base: Fixture = {
  id: 'base',
  kind: 'hollow_partition',
  cx: 2.4,
  cz: 2,
  w: 3.6,
  d: 0.2,
  h: 3.2,
}
function input(items: LayoutItem[] = [], fixtures: Fixture[] = []): SeamInput {
  return {
    space,
    shop: 'side_hall',
    si: 'SI2.0',
    facade: true,
    layout: { schemaVersion: 3, planning: null, items, fixtures },
  }
}

describe('SI wall divisions', () => {
  it('divides ordinary SI1 walls equally but keeps standalone steel returns', () => {
    expect(mm(divideWall('SI1.0', 4.8, 3.2, []).cuts)).toEqual([1200, 2400, 3600])
    expect(mm(divideWall('SI1.0', 4.8, 3.2, [brand]).cuts)).toEqual([200, 1675, 3125, 4600])
    expect(divideWall('SI1.0', 1.6, 3.2, [brand]).review).toBe(true)
  })
  it('aligns SI1 modules even beside branding and equally divides the remaining area', () => {
    const panels: Panel[] = [
      { kind: 'cabinet', start: 0.8, end: 3.2, bottom: 0, top: 2.4 },
      { kind: 'cabinet', start: 0.6, end: 4.2, bottom: 0, top: 2.4 },
      { kind: 'display', start: 0.4, end: 2.4, bottom: 1.2, top: 2.4 },
      { ...brand, kind: 'leica', start: 1.405, end: 3.395 },
    ]
    for (const panel of panels) {
      expect(divideWall('SI1.0', 4.8, 3.2, [panel])).toEqual(si2([panel]))
      expect(divideWall('SI1.0', 4.8, 3.2, [panel, brand])).toEqual(si2([panel]))
    }
  })
  it('keeps the original SI1 grey wall and aluminium faces, excluding white gypsum on capture', () => {
    const planner = new SeamPlanner()
    const first = { ...input([], [base]), si: 'SI1.0' as const }
    const faces = planner.plan(first)
    expect(mm(faces[0]!.cuts)).toEqual([1200, 2400, 3600])
    expect(faces.filter((f) => !f.boundary && f.cuts.length)).toHaveLength(2)
    const painted = {
      ...first,
      layout: { ...first.layout, fixtures: [{ ...base, finish: 'matte_white_gypsum' as const }] },
    }
    const preview = planner.plan(painted)
    expect(preview).toEqual(faces.filter((f) => f.boundary))
    expect(planner.plan(painted, true)).toEqual(preview)
  })
  it('centres SI2 feature sheets, while regular walls get equal infill', () => {
    expect(mm(si2([brand], 4).cuts)).toEqual([800, 2000, 3200])
    expect(mm(si2([], 4).cuts)).toEqual([1000, 2000, 3000])
  })
  it('adds the extra 3.6 m cabinet joint only above the cabinet', () => {
    const cuts = si2([
      { ...brand, kind: 'cabinet', start: 0.6, end: 4.2, bottom: 0, top: 2.4 },
    ]).cuts
    expect(mm(cuts)).toEqual([600, 2400, 4200])
    expect(cuts[1]).toMatchObject({ bottom: 2.4, top: 3.2 })
  })
  it('keeps wide display infill below the screen and masks Leica artwork', () => {
    const cuts = si2([{ kind: 'display', start: 0.4, end: 2.4, bottom: 1.2, top: 2.4 }], 2.8).cuts
    expect(mm(cuts)).toEqual([400, 1400, 2400])
    expect(cuts[1]?.top).toBe(1.2)
    const leica = si2([{ ...brand, kind: 'leica', start: 1.405, end: 3.395 }]).cuts
    expect(mm(leica)).toEqual([1200, 2400, 2400, 3600])
    expect(leica[1]?.top).toBe(1.8)
    expect(leica[2]?.bottom).toBe(2.15)
  })
  it.each(['SI1.0', 'SI2.0'] as const)(
    '%s skips the open entrance and gypsum and updates only affected faces',
    (si) => {
      const planner = new SeamPlanner()
      const data = { ...input([cabinet], [{ ...base, finish: 'matte_white_gypsum' }]), si }
      const before = planner.plan(data)
      expect(before).toHaveLength(3)
      expect(mm(before[0]!.cuts)).toEqual([1200, 3600])
      const moved = planner.plan({
        ...data,
        layout: { ...data.layout, items: [{ ...cabinet, cx: 2 }] },
      })
      expect(mm(moved[0]!.cuts)).toEqual([800, 3200, 4000])
      expect(moved[1]).toBe(before[1])
      expect(moved[2]).toBe(before[2])
    },
  )
  it.each(['广告机', '灯箱'])(
    'aligns SI1 %s and preserves the lower seam on material capture',
    (name) => {
      const panel: LayoutItem = {
        ...cabinet,
        name,
        function: name === '灯箱' ? 'signage' : 'screen',
        mount: 'embedded',
        cx: 2,
        cz: -0.04,
        w: 2,
        d: 0.08,
        h: 1.2,
        elevation: 1.2,
      }
      const planner = new SeamPlanner()
      const data = { ...input([panel]), si: 'SI1.0' as const }
      const preview = planner.plan(data)[0]!.cuts
      expect(mm(preview)).toEqual([1000, 2000, 3000, 3900])
      expect(preview[1]!.top).toBe(1.2)
      expect(planner.plan(data, true)[0]!.cuts).toEqual(preview)
    },
  )
  it('recognises a flush embedded panel on a rotated partition and ignores facade branding', () => {
    const panel: LayoutItem = {
      ...cabinet,
      name: '广告机',
      function: 'screen',
      mount: 'embedded',
      cx: 2.46,
      cz: 2,
      w: 0.08,
      d: 2,
      h: 1.2,
      elevation: 1.2,
      rotation: 90,
    }
    const planner = new SeamPlanner()
    const faces = planner.plan(input([panel], [{ ...base, rotation: 90 }]))
    expect(faces.some((f) => !f.boundary && f.cuts.some((c) => c.top === 1.2))).toBe(true)
    const logo: LayoutItem = {
      ...cabinet,
      name: '影石',
      function: 'signage',
      mount: 'wall',
      h: 0.35,
    }
    const first = { ...input([logo]), si: 'SI1.0' as const }
    expect(planner.plan(first)[0]?.cuts).toHaveLength(4)
    expect(
      planner.plan({
        ...first,
        layout: {
          ...first.layout,
          items: [
            { ...logo, facadeMount: { point: [0, 0], outward: [1, 0], depthAxis: 'z', recess: 0 } },
          ],
        },
      })[0]?.cuts,
    ).toHaveLength(3)
  })
  it('coalesces changes, revalidates a capture and clears disabled batches', () => {
    const layer = new WallSeamLayer()
    const report = vi.fn()
    const data = input([cabinet], [base])
    layer.set(data, report)
    layer.set(data, report)
    layer.flush()
    const positions = layer.boundary.geometry.getAttribute('position')
    expect(report).toHaveBeenCalledTimes(1)
    expect(layer.boundary.visible).toBe(true)
    expect(positions.getX(0)).toBeCloseTo(1.199, 4)
    const next = {
      ...data,
      layout: { ...data.layout, items: [cabinet, { ...cabinet, function: 'seating' as const }] },
    }
    layer.set(next, report)
    layer.flush()
    expect(report).toHaveBeenCalledTimes(1)
    const version = 'version' in positions ? positions.version : 0
    layer.flush(true)
    expect(report).toHaveBeenCalledTimes(2)
    expect('version' in positions ? positions.version : 0).toBeGreaterThan(version)
    expect(layer.boundary.geometry.getAttribute('position')).toBe(positions)
    layer.set(undefined, report)
    layer.flush()
    expect(layer.boundary.visible).toBe(false)
    expect(layer.group.children.every((mesh) => !mesh.visible)).toBe(true)
    layer.dispose()
  })
})
