import { describe, expect, it } from 'vitest'
import { polygonArea } from '../geometry/polygon.ts'
import { FixtureSchema } from '../schemas/layout.ts'
import type { Fixture } from '../schemas/layout.ts'
import {
  editFixtureOutline,
  fixtureOutline,
  fixtureOutlineFaces,
  fixtureOutlineProblem,
  fixtureOutlineTriangles,
} from './outline.ts'

const legacy: Fixture = {
  id: 'wall-1',
  kind: 'hollow_partition',
  cx: 2,
  cz: 2,
  w: 2,
  d: 1,
  h: 3.2,
  finish: 'matte_white_gypsum',
}

describe('墙面基层的多边形兼容', () => {
  it('旧矩形读取时保留原字段，插入节点不改变形状及旧参数', () => {
    const old = FixtureSchema.parse(legacy)
    expect(old.outline).toBeUndefined()
    const original = fixtureOutline(old)
    const inserted = editFixtureOutline(old, { type: 'insert', edge: 3 })
    expect(inserted).not.toHaveProperty('error')
    if ('error' in inserted) throw Error(inserted.error)
    expect(inserted.selected).toBe(4)
    expect(fixtureOutline(inserted.fixture)).toEqual([...original, [1, 2]])
    expect(FixtureSchema.parse(inserted.fixture)).toMatchObject(legacy)
    expect(inserted.fixture.outline).toHaveLength(5)
  })

  it('凹多边形保留边段、面积以及可独立缩放的局部轮廓', () => {
    const inserted = editFixtureOutline(legacy, { type: 'insert', edge: 0 })
    if ('error' in inserted) throw Error(inserted.error)
    const moved = editFixtureOutline(inserted.fixture, { type: 'move', vertex: 1, point: [2, 2.1] })
    if ('error' in moved) throw Error(moved.error)
    const outline = fixtureOutline(moved.fixture)
    expect(outline[1]).toEqual([2, 2.1])
    const cells = fixtureOutlineTriangles(outline)
    expect(cells).toHaveLength(3)
    expect(cells.reduce((total, cell) => total + polygonArea(cell), 0)).toBeCloseTo(
      polygonArea(outline),
    )
    expect(fixtureOutlineFaces(outline)[0]?.outward[0]).toBeGreaterThan(0)
    const resized = fixtureOutline({ ...moved.fixture, w: moved.fixture.w * 2 })
    expect(polygonArea(resized)).toBeCloseTo(polygonArea(outline) * 2)
  })

  it('旋转矩形按实际边中点插入，保留原旋转及尺寸', () => {
    const rotated = { ...legacy, rotation: 37 }
    const inserted = editFixtureOutline(rotated, { type: 'insert', edge: 0 })
    if ('error' in inserted) throw Error(inserted.error)
    expect(inserted.fixture.rotation).toBe(37)
    expect(inserted.fixture.w).toBeCloseTo(2)
    expect(inserted.fixture.d).toBeCloseTo(1)
    expect(fixtureOutline(inserted.fixture)[2]?.[0]).toBeCloseTo(fixtureOutline(rotated)[1]![0])
  })

  it('反馈自交、贴点和不足三点，源对象可继续编辑', () => {
    expect(
      fixtureOutlineProblem([
        [0, 0],
        [1, 1],
        [0, 1],
        [1, 0],
      ]),
    ).toMatch(/交叉/)
    expect(editFixtureOutline(legacy, { type: 'move', vertex: 0, point: [3, 1.5] })).toHaveProperty(
      'error',
    )
    const triangle = editFixtureOutline(legacy, { type: 'remove', vertex: 1 })
    if ('error' in triangle) throw Error(triangle.error)
    expect(editFixtureOutline(triangle.fixture, { type: 'remove', vertex: 1 })).toEqual({
      error: '墙面基层至少保留 3 个节点。',
    })
    expect(
      FixtureSchema.safeParse({
        ...legacy,
        outline: [
          [-0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
          [0.5, -0.5],
        ],
      }).success,
    ).toBe(false)
    expect(legacy.outline).toBeUndefined()
  })
})
