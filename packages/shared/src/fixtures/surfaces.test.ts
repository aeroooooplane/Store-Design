import { describe, expect, it } from 'vitest'
import { editFixtureOutline, fixtureOutline, fixtureOutlineFaces } from './outline.ts'
import {
  fixtureFlushSnap,
  followFixtureOutline,
  mountedFixture,
  snapToFixtureOutline,
} from './surfaces.ts'
import type { Fixture, LayoutItem } from '../schemas/layout.ts'

const fixture: Fixture = {
  id: 'wall',
  kind: 'hollow_partition',
  cx: 2,
  cz: 2,
  w: 2,
  d: 2,
  h: 3.2,
  outline: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0],
    [-0.5, 0.5],
  ],
}

const logo: LayoutItem = {
  id: 'wordmark',
  name: '墙面标识',
  function: 'signage',
  assetId: null,
  cx: 2,
  cz: 2,
  w: 0.6,
  d: 0.06,
  h: 0.3,
  rotation: 0,
  locked: false,
  placeholder: false,
  mount: 'wall',
}

describe('多边形墙面基层的道具吸附', () => {
  it('贴到实际斜边并朝外；边形变化时同一步旋转、跟随', () => {
    const face = fixtureOutlineFaces(fixtureOutline(fixture))[2]!
    const placed = snapToFixtureOutline(logo, [fixture], [], {
      point: [2, 2.5],
      front: '+Z',
      reach: 0.04,
      normal: face.outward,
      targetId: fixture.id,
    })
    expect(placed).toMatchObject({ cx: 2.013, cz: 2.527, elevation: 2.1, mount: 'wall' })
    const item = { ...logo, ...placed }
    expect(mountedFixture(item, [fixture])?.id).toBe(fixture.id)
    const edit = { type: 'move', vertex: 3, point: [1, 2.7] } as const
    const modified = editFixtureOutline(fixture, edit)
    if ('error' in modified) throw Error(modified.error)
    const [moved] = followFixtureOutline([item], fixture, modified.fixture, edit)
    expect(moved?.rotation).not.toBe(item.rotation)
    expect(moved?.elevation).toBe(item.elevation)
    expect(mountedFixture(moved!, [modified.fixture])?.id).toBe(fixture.id)
  })

  it('贴齐实际斜面而不靠凹角的虚拟包围框', () => {
    const support = snapToFixtureOutline(logo, [fixture], [], {
      point: [2, 2.5],
      front: '+Z',
      reach: 0.04,
    })!
    expect(fixtureFlushSnap(support, [2.04, 2.58], [fixture], 0.1)).toMatchObject({
      cx: expect.any(Number),
      cz: expect.any(Number),
    })
    expect(fixtureFlushSnap(logo, [3, 2.95], [fixture], 0.1)).toBeNull()
  })

  it('插入共线点时不会推走跨过中点的标识，旧矩形上已装标识仍然跟随', () => {
    const legacy: Fixture = { ...fixture, outline: undefined }
    const item = { ...logo, cx: 2, cz: 0.97, rotation: 180, elevation: 1.5 }
    const edit = { type: 'insert', edge: 0 } as const
    const modified = editFixtureOutline(legacy, edit)
    if ('error' in modified) throw Error(modified.error)
    const [moved] = followFixtureOutline([item], legacy, modified.fixture, edit)
    expect(moved).toEqual(item)
    expect(mountedFixture(moved!, [modified.fixture])?.id).toBe(fixture.id)
  })

  it('拒绝贴到凹多边形外包矩形的虚拟边，配件柜开槽也不提供贴墙面', () => {
    expect(
      snapToFixtureOutline(logo, [fixture], [], {
        point: [3, 2.8],
        front: '+Z',
        reach: 0.04,
      }),
    ).toBeNull()
    const cabinet: LayoutItem = {
      ...logo,
      id: 'cabinet',
      function: 'side_cabinet',
      mount: 'floor',
      cx: 2,
      cz: 1,
      w: 0.9,
      d: 0.6,
      h: 2.3,
    }
    expect(
      snapToFixtureOutline(logo, [fixture], [cabinet], {
        point: [2, 1],
        front: '+Z',
        reach: 0.04,
        normal: [0, -1],
      }),
    ).toBeNull()
  })
})
