import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { rectangleSpace } from '@store/shared'
import type { Fixture } from '@store/shared'
import { PlanView } from './PlanView.tsx'
import { standaloneSvg } from './plan-export.ts'
afterEach(cleanup)
it.each([false, true])('墙面基层在平面与导出中不叠加标签，仍可点选，异形=%s', (polygon) => {
  const f: Fixture = {
    id: 'base',
    kind: 'hollow_partition',
    cx: 3,
    cz: 2,
    w: 2,
    d: 0.3,
    h: 2.7,
    ...(polygon
      ? {
          outline: [
            [0, 0],
            [1, 0],
            [1, 1],
            [0.2, 1],
          ] as [number, number][],
        }
      : {}),
  }
  const select = vi.fn()
  const { container } = render(
    <PlanView
      title="平面"
      space={rectangleSpace(6, 4, 3)}
      layout={{ schemaVersion: 3, planning: null, items: [], fixtures: [f] }}
      onFixturePointerDown={select}
    />,
  )
  const group = container.querySelector('[data-fixture-id="base"]')!
  expect(group.querySelector('text,title')).toBeNull()
  expect(group.getAttribute('aria-label')).toContain('墙面基层')
  const shape = group.querySelector('.plan-fixture-shape')!
  expect(shape.getAttribute('fill')).toContain('url(#')
  fireEvent.pointerDown(shape)
  expect(select).toHaveBeenCalledOnce()
  const output = standaloneSvg(container.querySelector('svg')!, 1800)
  expect(output).not.toContain('空心隔板')
  expect(output).not.toMatch(/<text[^>]*>[^<]*墙面基层/)
})
