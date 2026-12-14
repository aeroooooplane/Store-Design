import { describe, it, expect } from 'vitest'
import { fixtureOutline, editFixtureOutline } from '@store/shared'
import type { Fixture, Point } from '@store/shared'
import { angledEdge, dragEdge, dragVertex, edgeAngle } from './wall-edge.ts'
const wall: Fixture = {
  id: 'test',
  kind: 'hollow_partition',
  cx: 2,
  cz: 1,
  w: 2,
  d: 1,
  h: 3.2,
  rotation: 30,
}
const p = fixtureOutline(wall)
describe('基层自由编辑', () => {
  it('双击取最近的 45° 方向，手填角度沿相邻边求交', () => {
    for (const [angle, expected] of [
      [undefined, 45],
      [20, 20],
    ] as const) {
      const edit = angledEdge(p, 0, angle)
      if (typeof edit === 'string') throw Error(edit)
      const next = editFixtureOutline(wall, edit)
      if ('error' in next) throw Error(next.error)
      const points = fixtureOutline(next.fixture)
      expect(edgeAngle(points, 0)).toBe(expected)
      expect(edgeAngle(points, 1)).toBe(120)
      expect(edgeAngle(points, 3)).toBe(-60)
    }
    expect(typeof angledEdge(p, 0, 120)).toBe('string')
  })
  it('整边移动保持方向，恢复矩形保留旋转和外接尺寸', () => {
    const edit = dragEdge(p, 3, [0.1, 0.02], false, false)
    const next = editFixtureOutline(wall, edit)
    if ('error' in next) throw Error(next.error)
    expect(edgeAngle(fixtureOutline(next.fixture), 3)).toBe(-60)
    const restored = editFixtureOutline(next.fixture, { type: 'rectangle' })
    if ('error' in restored) throw Error(restored.error)
    expect(restored.fixture.outline).toBeUndefined()
    expect(restored.fixture.rotation).toBe(30)
    expect(restored.fixture.w).toBe(next.fixture.w)
  })
  it('正交与锁点独立生效，越过对边会被拒绝', () => {
    const a: Point[] = [
      [0, 0],
      [2, 0],
      [2, 1],
      [0, 1],
    ]
    expect(dragVertex(a, 0, [0.142, 0.03], false, false)).toEqual([0.142, 0.03])
    expect(dragVertex(a, 0, [0.142, 0.03], true, true)).toEqual([0.15, 0])
    expect(dragEdge(a, 0, [0.04, 0.17], true, true)).toMatchObject({ a: [0, 0.15], b: [2, 0.15] })
    expect(
      editFixtureOutline({ ...wall, rotation: 0 }, dragEdge(a, 0, [0, 2], true, true)),
    ).toHaveProperty('error')
  })
})
