import { describe, expect, it } from 'vitest'
import { facadeRun, isStraightFacade, rectangleSpace } from '@store/shared'
import type { DoubleFacade, Facade, Space } from '@store/shared'
import { initialFacade } from '../facade/facade-initial.ts'
import {
  facadeQuickError,
  linkedDoubleFascia,
  linkedDoubleOpening,
  linkedFacadeHeight,
} from './facade-quick-dimensions.ts'

const room = rectangleSpace(8, 6, 3.2)
const straight: Facade = {
  a: [0, 6],
  b: [8, 6],
  openingWidth: 7,
  clearHeight: 2.5,
  fasciaHeight: 0.7,
  screenInset: 0.05,
}

describe('门头右栏高度与默认边', () => {
  it('新建门头默认沿整边和局部开放边，保留实际净宽', () => {
    const whole = initialFacade(room, 'straight')!
    expect(isStraightFacade(whole) && facadeRun(room.boundary, whole)?.edge).toBe(2)
    expect(whole).toMatchObject({ openingWidth: 8 })
    const partial: Space = { ...room, entrances: [], openEdges: [{ a: [8, 1], b: [8, 4.5] }] }
    const placed = initialFacade(partial, 'straight')!
    expect(isStraightFacade(placed) && facadeRun(partial.boundary, placed)?.edge).toBe(1)
    expect(placed).toMatchObject({ openingWidth: 3.5 })
  })
  it('固定当前上沿双向联动，并拒绝越界', () => {
    expect(linkedFacadeHeight(straight, 'fasciaHeight', 800)).toEqual({
      clearHeight: 2.4,
      fasciaHeight: 0.8,
    })
    expect(linkedFacadeHeight(straight, 'clearHeight', 2300)).toEqual({
      clearHeight: 2.3,
      fasciaHeight: 0.9,
    })
    expect(
      facadeQuickError(room, {
        ...straight,
        ...linkedFacadeHeight(straight, 'fasciaHeight', 3150),
      }),
    ).toContain('净高至少 100 mm')
    const existingLow = { ...straight, clearHeight: 2.4 }
    expect(linkedFacadeHeight(existingLow, 'fasciaHeight', 800)).toEqual({
      clearHeight: 2.3,
      fasciaHeight: 0.8,
    })
  })
  it('双入口保留对侧净高，框架不写入虚构的入口尺寸', () => {
    const double: DoubleFacade = {
      kind: 'double',
      a: straight.a,
      b: straight.b,
      screenInset: 0.05,
      fasciaHeight: 0.7,
      joint: 'continuous',
      openings: [
        { offset: 0, width: 3.6, clearHeight: 2.5 },
        { offset: 4, width: 4, clearHeight: 2.35 },
      ],
    }
    expect(linkedDoubleOpening(double, 0, 2400)).toMatchObject({
      fasciaHeight: 0.8,
      openings: [{ clearHeight: 2.4 }, { clearHeight: 2.35 }],
    })
    expect(linkedDoubleOpening(double, 1, 2300)).toMatchObject({
      fasciaHeight: 0.7,
      openings: [{ clearHeight: 2.5 }, { clearHeight: 2.3 }],
    })
    expect(linkedDoubleFascia(double, 820)).toMatchObject({
      openings: [{ clearHeight: 2.38 }, { clearHeight: 2.35 }],
    })
    expect(linkedDoubleFascia(double, 900)).toBeNull()
    expect(
      facadeQuickError(room, {
        kind: 'island_hanging',
        a: [0, 6],
        b: [8, 6],
        top: 3.1,
        beamHeight: 3.05,
        face: 'outward',
      }),
    ).toContain('框架下沿净高')
  })
})
