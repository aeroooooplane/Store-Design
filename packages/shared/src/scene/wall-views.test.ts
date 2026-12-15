import { describe, expect, it } from 'vitest'
import { edges, locatePoint } from '../geometry/index.ts'
import type { Camera } from '../schemas/camera.ts'
import type { Point } from '../geometry/index.ts'
import { rectangleSpace } from '../schemas/space.ts'
import type { Space } from '../schemas/space.ts'
import { LayoutSchema } from '../schemas/layout.ts'
import { defaultCameras, defaultCameraIndex, refreshDefaultCamera } from './views.ts'
import { cameraScene, plan } from './camera-solids.ts'

const hall: Space = {
  ...rectangleSpace(8, 6, 3.2),
  shopType: 'side_hall',
  entrances: [],
  openEdges: [{ a: [0, 6], b: [8, 6] }],
}
const island: Space = {
  ...hall,
  shopType: 'island',
  openEdges: edges(hall.boundary).map(([a, b]) => ({ a: [...a], b: [...b] })),
}
const table = {
  id: 't',
  assetId: null,
  function: 'island_table',
  name: '中岛桌',
  cx: 4,
  cz: 3,
  w: 1.8,
  d: 0.9,
  h: 0.9,
  rotation: 0,
  placeholder: true,
}
const layout = LayoutSchema.parse({ schemaVersion: 3, items: [table] })

// Independently project all four corners through the stored 3:2 camera.
function expectWholeFace(camera: Camera, a: Point, b: Point, height: number) {
  const {
    position: [x, y, z],
    target: [tx, ty, tz],
    fovDeg,
  } = camera
  expect(y).toBe(ty)
  const length = Math.hypot(tx - x, tz - z)
  const dx = (tx - x) / length,
    dz = (tz - z) / length
  for (const [u, v] of [a, b]) {
    const depth = (u - x) * dx + (v - z) * dz
    const half = depth * Math.tan((fovDeg * Math.PI) / 360)
    expect(depth).toBeGreaterThan(0)
    expect(Math.abs((u - x) * dz - (v - z) * dx)).toBeLessThan(half * 1.5 * 0.94)
    for (const level of [0, height]) expect(Math.abs(level - y)).toBeLessThan(half * 0.94)
  }
}

describe('店内正视', () => {
  it('旋转后仍逐一正对左、右和后墙', () => {
    const rotate = ([x, z]: Point): [number, number] => [x * 0.8 - z * 0.6 + 4, x * 0.6 + z * 0.8]
    const rotated = {
      ...hall,
      boundary: hall.boundary.map(rotate),
      openEdges: hall.openEdges.map(({ a, b }) => ({ a: rotate(a), b: rotate(b) })),
    }
    const shots = defaultCameras(rotated).slice(1, 4)
    expect(shots.map((c) => c.name)).toEqual(['左墙正视', '右墙正视', '后墙正视'])
    const normals = [
      [0.8, 0.6],
      [-0.8, -0.6],
      [-0.6, 0.8],
    ] as const
    shots.forEach(({ position, target }, i) => {
      const [x, z] = normals[i]!
      const edge = [3, 1, 0][i]!
      expectWholeFace(
        shots[i]!,
        rotated.boundary[edge]!,
        rotated.boundary[(edge + 1) % 4]!,
        rotated.height,
      )
      expect(locatePoint(plan(position), rotated.boundary)).toBe('inside')
      expect(position[1]).toBe(target[1])
      expect(Math.abs((position[0] - target[0]) * z - (position[2] - target[2]) * x)).toBeLessThan(
        0.002,
      )
    })
  })
  it('中岛仅按实际墙面、隔板或展台取景', () => {
    const displays = LayoutSchema.parse({
      ...layout,
      fixtures: [
        { kind: 'hollow_partition', id: 'partition', cx: 1.7, cz: 1, w: 3, h: 2.4, d: 0.16 },
      ],
    })
    for (const openEdges of [island.openEdges, island.openEdges.slice(1)]) {
      const shop = { ...island, openEdges }
      const scene = cameraScene(shop, 'island', displays)
      const shots = defaultCameras(shop, 'side_hall', displays).slice(1, 6)
      expect(shots.some((c) => c.name.includes('墙'))).toBe(openEdges.length === 3)
      const divider = shots.find((c) => c.name.includes('隔板'))!
      expectWholeFace(divider, [0.2, 1.08], [3.2, 1.08], 2.4)
      if (openEdges.length === 3)
        expectWholeFace(
          shots.find((c) => c.name.includes('墙'))!,
          [0, 0],
          [8, 0],
          shop.height,
        )
      for (const { position, target } of shots) {
        expect(locatePoint(plan(position), shop.boundary)).toBe('inside')
        expect(scene.clear(position, target)).toBe(true)
        expect(position[0] === target[0] || position[2] === target[2]).toBe(true)
      }
    }
  })
  it('全开中岛分配机位给隔板、展台和高柜，避开高柜窄侧面', () => {
    const fixtures = [
      { kind: 'hollow_partition', id: 'partition', cx: 1.7, cz: 1, w: 3, h: 2.4, d: 0.16 },
    ]
    const items = [
      { ...table, cz: 3.2 },
      { ...table, id: 'cabinet', cx: 6.65, w: 0.55, d: 1.8, h: 1.9 },
    ]
    const shots = defaultCameras(
      island,
      undefined,
      LayoutSchema.parse({ ...layout, items, fixtures }),
    ).slice(1, 6)
    expect(shots.some((c) => c.name.includes('隔板'))).toBe(true)
    expect(shots.some((c) => c.target[1] < 0.9)).toBe(true)
    expect(
      shots.some((c) => Math.abs(c.target[0] - 6.335) < 0.01 && c.position[2] === c.target[2]),
    ).toBe(true)
    expect(shots.filter((c) => c.target[0] > 6)).toHaveLength(1)
  })
  it('高墙横跨轮廓起点，连续直线拼回整面，开口两侧保留独立墙段', () => {
    const space: Space = {
      ...hall,
      height: 5,
      boundary: [
        [3, 0],
        [8, 0],
        [8, 6],
        [0, 6],
        [0, 0],
      ],
    }
    const walls = cameraScene(space, 'side_hall').faces
    expect(walls).toHaveLength(3)
    expectWholeFace(defaultCameras(space)[3]!, [0, 0], [8, 0], 5)
    const split: Space = { ...space, openEdges: [...space.openEdges, { a: [2, 0], b: [4, 0] }] }
    expect(cameraScene(split, 'side_hall').faces).toHaveLength(4)
  })
  it('靠墙陈列柜参与构图，左右墙和后墙都完整入镜', () => {
    const shelves = LayoutSchema.parse({
      ...layout,
      items: [
        { ...table, cz: 3.2 },
        { ...table, id: 'left', cx: 0.27, cz: 2, w: 0.5, d: 2.5, h: 2.1 },
        { ...table, id: 'right', cx: 7.73, cz: 2.2, w: 0.5, d: 2, h: 1.9 },
        { ...table, id: 'middle', cx: 4, cz: 1, w: 1.2, d: 0.5, h: 2.4 },
      ],
    })
    const shots = defaultCameras(hall, undefined, shelves)
    expectWholeFace(shots[1]!, [0, 0], [0, 6], hall.height)
    expectWholeFace(shots[2]!, [8, 0], [8, 6], hall.height)
    expectWholeFace(shots[3]!, [0, 0], [8, 0], hall.height)
  })
  it('中心线畅通但画面一侧被柱子遮住时，仍平移或推近镜头', () => {
    const shop: Space = {
      ...hall,
      obstacles: [
        {
          kind: 'column',
          polygon: [
            [2.6, 2.3],
            [3.1, 2.3],
            [3.1, 2.9],
            [2.6, 2.9],
          ],
          height: null,
          label: null,
        },
      ],
    }
    const scene = cameraScene(shop, 'side_hall')
    const original = defaultCameras(hall)[3]!
    expect(scene.clear(original.position, original.target)).toBe(true)
    expect(scene.clear(original.position, [2.24, 1.6, 0.04])).toBe(false)
    const shot = defaultCameras(shop)[3]!
    expect(shot.name).toBe('后墙正视')
    expect(shot.position).not.toEqual(original.position)
    expect(scene.clear(shot.position, [2.24, 1.6, 0.04])).toBe(true)
    expectWholeFace(shot, [0, 0], [8, 0], hall.height)
    expect(shot.position[0]).toBe(shot.target[0])
    expect(scene.clear(shot.position, shot.target)).toBe(true)
  })
  it('高柜挡住后墙时横移，仍将整片墙收入画面', () => {
    const tall = LayoutSchema.parse({
      ...layout,
      items: [table, { ...table, id: 'tall', cx: 4, cz: 1, w: 1.2, d: 0.5, h: 2.4 }],
    })
    const shot = defaultCameras(hall, undefined, tall)[3]!
    expect(shot.name).toBe('后墙正视')
    expectWholeFace(shot, [0, 0], [8, 0], hall.height)
    expect(Math.abs(shot.position[0] - 4)).toBeGreaterThan(0.6)
    expect(shot.position[0]).toBe(shot.target[0])
    expect(cameraScene(hall, 'side_hall', tall).clear(shot.position, shot.target)).toBe(true)
  })
  it('可反复重算新旧视角，并保留手动视角和改名视角', () => {
    const shots = defaultCameras(hall, undefined, layout)
    expect(shots.map(defaultCameraIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    for (const name of ['左前方', '入口左斜视', '左墙正视']) {
      const old = { ...shots[0]!, name }
      expect(refreshDefaultCamera(old, shots)).toEqual(shots[1])
      expect(defaultCameraIndex({ ...old, source: 'user' })).toBe(-1)
    }
    expect(defaultCameraIndex({ ...shots[2]!, name: '自定位置' })).toBe(-1)
  })
})
