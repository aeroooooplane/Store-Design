import { describe, expect, it } from 'vitest'
import { locatePoint } from '../geometry/index.ts'
import type { Point } from '../geometry/index.ts'
import { rectangleSpace } from '../schemas/space.ts'
import type { Space } from '../schemas/space.ts'
import { defaultCameras, sceneFrame } from './views.ts'
import { cameraScene } from './camera-solids.ts'

const plan = (camera: { position: readonly number[] } | { target: readonly number[] }) => {
  const v = 'position' in camera ? camera.position : camera.target
  return [v[0], v[2]] as Point
}

/** The views as computed before targets moved inside the shop (bounding-box centre). */
type Vec3 = [number, number, number]

function legacyCameras(space: Space): { position: Vec3; target: Vec3 }[] {
  const f = sceneFrame(space)
  const span = Math.max(f.width, f.depth)
  const at = (across: number, along: number): Point => {
    const a = (across - 0.5) * f.width
    const b = (along - 0.5) * f.depth
    return [
      f.center[0] + f.right[0] * a + f.front[0] * b,
      f.center[1] + f.right[1] * a + f.front[1] * b,
    ]
  }
  const presets = [
    [0.5, 1.15, 1.8],
    [-0.7, 1, 1.4],
    [1.7, 1, 1.4],
    [1.7, 1, -0.4],
    [-0.7, 1, -0.4],
    [0.5, 1.3, -0.85],
    [0.5, 2.4, 0.501],
  ] as const
  const target: Vec3 = [f.center[0], space.height * 0.25, f.center[1]]
  const orbit = presets.map(([across, height, along]) => {
    const [x, z] = at(across, along)
    return { position: [x, span * height, z] as Vec3, target }
  })
  const outside: Point = [f.entrance[0] + f.front[0] * 0.8, f.entrance[1] + f.front[1] * 0.8]
  const inside: Point = [
    f.entrance[0] - f.front[0] * f.depth * 0.75,
    f.entrance[1] - f.front[1] * f.depth * 0.75,
  ]
  return [
    ...orbit,
    {
      position: [outside[0], Math.min(1.65, space.height * 0.6), outside[1]],
      target: [inside[0], Math.min(1.35, space.height * 0.45), inside[1]],
    },
  ]
}

const expectClose = (actual: readonly number[], expected: readonly number[]) =>
  expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 3))

describe('defaultCameras on rectangles', () => {
  const cases: [string, Space][] = [
    [
      '8 × 6, front entrance',
      { ...rectangleSpace(8, 6, 3.2), entrances: [{ a: [3, 6], b: [5, 6], kind: 'main' }] },
    ],
    [
      '12 × 5, left entrance',
      { ...rectangleSpace(12, 5, 3), entrances: [{ a: [0, 1], b: [0, 4], kind: 'main' }] },
    ],
    [
      '4 × 10, back entrance',
      { ...rectangleSpace(4, 10, 3.5), entrances: [{ a: [1, 0], b: [3, 0], kind: 'main' }] },
    ],
    ['6 × 6, no entrance', { ...rectangleSpace(6, 6, 2.8), entrances: [] }],
  ]
  it.each(cases)('%s: stays below the ceiling and avoids all solid walls', (_name, space) => {
    const cameras = defaultCameras(space, 'side_hall')
    const scene = cameraScene(space, 'side_hall')
    expect(cameras).toHaveLength(8)
    cameras.forEach((camera) => {
      expect(camera.position[1]).toBeLessThan(space.height)
      expect(scene.clear(camera.position, camera.target)).toBe(true)
    })
    if (!space.entrances.length) expect(cameras.every((c) => !c.name.includes('入口'))).toBe(true)
  })
})

describe('defaultCameras on irregular shops', () => {
  // U shape open at the bottom: the bounding-box centre (4.5, 3) is in the slot, outside.
  const u: Space = {
    ...rectangleSpace(9, 6, 3),
    boundary: [
      [0, 0],
      [9, 0],
      [9, 6],
      [6, 6],
      [6, 2],
      [3, 2],
      [3, 6],
      [0, 6],
    ],
    entrances: [{ a: [0, 6], b: [3, 6], kind: 'main' }],
  }

  it('looks at a point inside a U shape', () => {
    const cameras = defaultCameras(u, 'side_hall')
    for (const camera of cameras.slice(0, 7)) {
      expect(locatePoint(plan({ target: camera.target }), u.boundary)).toBe('inside')
    }
    expect(locatePoint(plan({ target: legacyCameras(u)[0]?.target ?? [] }), u.boundary)).toBe(
      'outside',
    )
  })

  it('ends the entrance view inside the shop when the entrance is in a notch', () => {
    const notch: Space = { ...u, entrances: [{ a: [6, 2], b: [3, 2], kind: 'main' }] }
    // Straight on it would end 2.5 m behind the back wall.
    expect(legacyCameras(notch)[7]?.target[2]).toBeLessThan(0)
    const view = defaultCameras(notch, 'side_hall')[7]
    expect(view?.name).toBe('入口方向')
    expect(locatePoint(plan({ target: view?.target ?? [] }), notch.boundary)).toBe('inside')
    expect(view?.target[0]).toBe(4.5)
  })

  // L shape: the top-right block is cut away, so a full-height back wall runs across the
  // middle of the plan (z = 6, x 4–10).
  const l: Space = {
    ...rectangleSpace(10, 10, 3),
    boundary: [
      [0, 0],
      [4, 0],
      [4, 6],
      [10, 6],
      [10, 10],
      [0, 10],
    ],
    entrances: [{ a: [8, 10], b: [4, 10], kind: 'main' }],
  }

  it('moves orbit views of an L shape that a full-height wall would block', () => {
    const scene = cameraScene(l, 'side_hall')
    for (const c of defaultCameras(l, 'side_hall')) {
      expect(scene.clear(c.position, c.target)).toBe(true)
    }
    const before = legacyCameras(l)[3]!
    expect(scene.clear(before.position, [2.35, 0.75, 7.65])).toBe(false)
  })

  it('keeps the cameras within a concave open island for its interior slots', () => {
    for (const view of defaultCameras(l, 'island').slice(1, 6)) {
      expect(locatePoint(plan(view), l.boundary)).toBe('inside')
    }
  })
})

describe('按可见开口取景', () => {
  const room: Space = {
    ...rectangleSpace(8, 6, 3.2),
    shopType: 'side_hall',
    entrances: [],
    openEdges: [{ a: [0, 1], b: [0, 3] }],
  }
  it('相机独立选择开口，不改变其他模块的正面', () => {
    const views = defaultCameras(room, 'island')
    expect(views[7]).toMatchObject({ position: [-0.8, 1.65, 2], target: [6, 1.35, 2] })
    expect(views[1]!.target[2]).toBeCloseTo(0.04)
    expect(views[2]!.target[2]).toBeCloseTo(5.96)
    expect(sceneFrame(room).front).toEqual([0, 1])
    expect(defaultCameras({ ...room, shopType: 'zone' })[7]).toEqual(views[7])
  })
  it('按开口长度及位置稳定选择，主入口优先，完全被柱子封堵时改用另一侧', () => {
    const multi: Space = { ...room, openEdges: [...room.openEdges, { a: [1, 0], b: [5, 0] }] }
    expect(defaultCameras(multi)[7]!.position).toEqual([3, 1.65, -0.8])
    expect(defaultCameras({ ...multi, openEdges: [...multi.openEdges].reverse() })).toEqual(
      defaultCameras(multi),
    )
    const main: Space = { ...multi, entrances: [{ a: [0, 3], b: [0, 1], kind: 'main' }] }
    expect(defaultCameras(main)[7]!.position).toEqual([-0.8, 1.65, 2])
    main.obstacles = [
      {
        kind: 'column',
        polygon: [
          [-0.3, 0.9],
          [0.4, 0.9],
          [0.4, 3.1],
          [-0.3, 3.1],
        ],
        height: null,
        label: null,
      },
    ]
    expect(defaultCameras(main)[7]!.position).toEqual([3, 1.65, -0.8])
  })
  it('中岛桌旁高柜挡住主轴时向侧面移动，仍穿过同一开口', () => {
    const space: Space = { ...room, openEdges: [{ a: [0, 0], b: [0, 6] }] }
    const layout = {
      schemaVersion: 3 as const,
      planning: null,
      items: [
        {
          id: '柜',
          function: 'accessory_cabinet' as const,
          assetId: null,
          name: '高柜',
          cx: 1,
          cz: 3,
          w: 0.5,
          d: 1.1,
          h: 2.4,
          rotation: 0,
          placeholder: true,
          locked: false,
        },
      ],
    }
    const view = defaultCameras(space, 'side_hall', layout)[7]!
    expect(view.position[0]).toBe(-0.8)
    expect(view.position[2]).not.toBe(3)
    expect(view.target[0]).toBeGreaterThan(2)
    expect(cameraScene(space, 'side_hall', layout).clear(view.position, view.target)).toBe(true)
  })
  it('斜边及旋转后保持同一局部开口的法向', () => {
    const rotate = ([x, z]: Point): [number, number] => [0.8 * x - 0.6 * z, 0.6 * x + 0.8 * z]
    const turned: Space = {
      ...room,
      boundary: room.boundary.map(rotate),
      openEdges: [{ a: rotate([0, 3]), b: rotate([0, 1]) }],
    }
    const view = defaultCameras(turned)[7]!
    expectClose(plan(view), rotate([-0.8, 2]))
    expectClose(plan({ target: view.target }), rotate([6, 2]))
  })
  it('门头净开口可独立形成入口，八个机位避让完整实墙、门楣和隔板', () => {
    const space: Space = {
      ...room,
      openEdges: [],
      facade: {
        a: [0, 6],
        b: [8, 6],
        openingWidth: 2,
        clearHeight: 2.6,
        fasciaHeight: 0.6,
        screenInset: 0.05,
      },
    }
    const layout = {
      schemaVersion: 3 as const,
      items: [],
      planning: null,
      fixtures: [
        { id: 'A', kind: 'hollow_partition' as const, cx: 4, cz: 3, w: 2, d: 0.2, h: 3.2 },
      ],
    }
    const views = defaultCameras(space, 'side_hall', layout)
    const scene = cameraScene(space, 'side_hall', layout)
    expect(views[7]!.position).toEqual([4, 1.65, 6.8])
    expect(views[7]!.target[2]).toBeGreaterThan(3.1)
    expect(scene.clear([4, 1.6, 7], [4, 1, 1])).toBe(false)
    expect(scene.clear([1, 1.6, 7], [1, 1, 1])).toBe(false)
    expect(scene.clear([4, 3, 7], [4, 3, 5])).toBe(false)
    for (const view of views) expect(scene.clear(view.position, view.target)).toBe(true)
  })
})
