import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { LayoutItem } from '@store/shared'
import { rectangleSpace } from '@store/shared'
import { PlanView } from './PlanView.tsx'
import { standaloneSvg } from './plan-export.ts'

afterEach(cleanup)
const screen: LayoutItem = {
  id: 'screen',
  assetId: 'asset-11479197',
  function: 'screen',
  mount: 'embedded',
  name: '广告机',
  cx: 3,
  cz: -0.025,
  w: 1.69,
  d: 0.05,
  h: 0.958,
  rotation: 0,
  locked: false,
  placeholder: false,
}
function plan(item: LayoutItem) {
  const before = structuredClone(item)
  const { container } = render(
    <PlanView
      title="平面"
      space={rectangleSpace(6, 4, 3)}
      layout={{ schemaVersion: 3, planning: null, items: [item] }}
    />,
  )
  expect(item).toEqual(before)
  return container
}
it.each([
  [0, 3, -0.025, 0, 'height', 'y', -0.2],
  [180, 3, 4.025, 4, 'height', 'y', 4],
  [90, 6.025, 2, 6, 'width', 'x', 6],
  [270, -0.025, 2, 0, 'width', 'x', -0.2],
] as const)(
  '内嵌广告机 %s° 只向后预留，正面齐墙，选框与导出同步',
  (rotation, cx, cz, front, dimension, axis, back) => {
    const turned = rotation % 180 !== 0
    const container = plan({
      ...screen,
      rotation,
      cx,
      cz,
      w: turned ? 0.05 : 1.69,
      d: turned ? 1.69 : 0.05,
    })
    const shape = container.querySelector('.plan-embedded')!
    for (const rect of [
      shape.querySelector('rect')!,
      container.querySelector('.plan-item-frame')!,
    ]) {
      expect(Number(rect.getAttribute(dimension))).toBeCloseTo(0.2)
      expect(Number(rect.getAttribute(axis))).toBeCloseTo(back)
    }
    const lines = shape.querySelectorAll('line')
    expect(lines).toHaveLength(2)
    expect(Number(lines[1]!.getAttribute(axis + '1'))).toBeCloseTo(front)
    expect(Math.abs(Number(lines[0]!.getAttribute(axis + '1')) - front)).toBeCloseTo(0.05)
    const svg = standaloneSvg(container.querySelector('svg')!, 1800)
    expect(svg).toContain(dimension + '="0.2"')
  },
)
it.each([0.116, 0.194, 0.2, 0.23])('总深不重复叠加，且不截短已有机身 %s', (d) => {
  const view = plan({ ...screen, d, cz: -d / 2 })
  expect(Number(view.querySelector('.plan-embedded rect')?.getAttribute('height'))).toBeCloseTo(
    Math.max(d, 0.2),
  )
})
it('竖屏斜放沿设备局部方向预留，图形和选框仍绕原中心旋转', () => {
  const view = plan({ ...screen, assetId: 'asset-2595839', w: 0.958, h: 1.69, cz: 2, rotation: 30 })
  const g = view.querySelector('.plan-embedded')!
  expect(g.parentElement?.getAttribute('transform')).toBe('rotate(30 3 2)')
  expect(Number(g.querySelector('rect')?.getAttribute('y'))).toBeCloseTo(1.825)
  expect(g.querySelector('rect')?.getAttribute('width')).toBe('0.958')
})
it.each(['wall', 'ceiling'] as const)('非内嵌 %s 保持薄轮廓', (mount) => {
  expect(
    plan({ ...screen, mount })
      .querySelector('.plan-mounted')
      ?.getAttribute('height'),
  ).toBe('0.05')
})
it('内嵌灯箱不套广告机留位', () => {
  const view = plan({
    ...screen,
    assetId: 'asset-90000003',
    function: 'signage',
    name: '灯箱',
    cz: -0.04,
    d: 0.08,
  })
  expect(view.querySelector('.plan-embedded rect')?.getAttribute('height')).toBe('0.08')
  expect(view.querySelectorAll('.plan-embedded line')).toHaveLength(1)
})
