import * as THREE from 'three'
import { expect, it, vi } from 'vitest'
import { SHOP_TYPES, rectangleSpace } from '@store/shared'
import type { Point } from '@store/shared'
import { contextFloor, matchContextFloor } from './context-floor.ts'
import { floorConstruction } from './floor-construction.ts'
import { buildRoom } from './room-builder.ts'
import { disposeGeometry } from './scene-geometry.ts'
function assertClosed(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute('position'),
    index = geometry.index,
    edges = new Map<string, number>()
  const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(5)).join(',')
  for (let i = 0; i < (index?.count ?? p.count); i += 3)
    for (let j = 0; j < 3; j++) {
      const a = index ? index.getX(i + j) : i + j,
        b = index ? index.getX(i + ((j + 1) % 3)) : i + ((j + 1) % 3)
      const edge = [key(a), key(b)].sort().join('|')
      edges.set(edge, (edges.get(edge) ?? 0) + 1)
    }
  expect([...edges.values()].every((n) => n === 2)).toBe(true)
}
const outlines: Point[][] = [
  rectangleSpace(8, 6, 3).boundary,
  [
    [0, 0],
    [5, 0],
    [5, 2],
    [2, 2],
    [2, 5],
    [0, 5],
  ],
  [
    [0, 0],
    [6, 0],
    [5, 4],
    [0, 4],
  ],
]
for (const width of [1.4, 2, 2.4])
  outlines.push([
    [0, 0],
    [6, 0],
    [6, 6],
    [3 + width / 2, 6],
    [3 + width / 2, 2],
    [3 - width / 2, 2],
    [3 - width / 2, 6],
    [0, 6],
  ])
it.each(SHOP_TYPES)('%s外圈为闭合实体，复用室内厚度和已有顶面标高', (shop) => {
  for (const boundary of outlines)
    for (const ring of [boundary, [...boundary].reverse()]) {
      const space = {
          ...rectangleSpace(8, 6, 3),
          boundary: ring.map(([x, z]): [number, number] => [x, z]),
        },
        before = structuredClone(space)
      const room = new THREE.Group()
      buildRoom(room, space, shop, new THREE.MeshStandardMaterial())
      const inside = room.children.find(
        (m) => m.userData['surface'] === 'floor' && !m.userData['contextFloor'],
      ) as THREE.Mesh
      const outside = room.children.find((m) => m.userData['contextFloor']) as ReturnType<
        typeof contextFloor
      >
      const spec = floorConstruction(shop)
      for (const mesh of [inside, outside]) mesh.geometry.computeBoundingBox()
      expect(inside.geometry.boundingBox!.max.y).toBeCloseTo(0)
      expect(outside.geometry.boundingBox!.max.y).toBeCloseTo(spec.contextTop)
      expect(outside.geometry.boundingBox!.max.y - outside.geometry.boundingBox!.min.y).toBeCloseTo(
        spec.thickness,
      )
      expect(inside.geometry.boundingBox!.max.y - inside.geometry.boundingBox!.min.y).toBeCloseTo(
        spec.thickness,
      )
      const p = outside.geometry.getAttribute('position'),
        normal = outside.geometry.getAttribute('normal'),
        uv = outside.geometry.getAttribute('uv')
      let vertical = 0
      for (let i = 0; i < p.count; i++) {
        expect(uv.getX(i)).toBeCloseTo(p.getX(i))
        expect(uv.getY(i)).toBeCloseTo(-p.getZ(i))
        if (Math.abs(normal.getY(i)) < 0.001) vertical++
      }
      expect(vertical).toBeGreaterThan(0)
      assertClosed(outside.geometry)
      const ray = new THREE.Raycaster(new THREE.Vector3(0.5, 2, 0.5), new THREE.Vector3(0, -1, 0))
      expect(ray.intersectObject(outside)).toHaveLength(0)
      ray.ray.origin.set(-0.5, 2, 0.5)
      expect(ray.intersectObject(outside).length).toBeGreaterThan(0)
      expect(space).toEqual(before)
      disposeGeometry(room)
    }
})
it('外扩仍为一米直角，材质和地砖贴图共享但不重复释放', () => {
  const mesh = contextFloor(rectangleSpace(8, 6, 3), 'side_hall')
  mesh.geometry.computeBoundingBox()
  expect(mesh.geometry.boundingBox!.min.x).toBe(-1)
  expect(mesh.geometry.boundingBox!.max.x).toBe(9)
  expect(mesh.geometry.boundingBox!.min.z).toBe(-1)
  expect(mesh.geometry.boundingBox!.max.z).toBe(7)
  const tiles = new THREE.MeshStandardMaterial({ color: '#bfbbb8', roughness: 0.45 })
  const map = new THREE.Texture()
  tiles.map = map
  const releaseMap = vi.spyOn(map, 'dispose')
  matchContextFloor(mesh.material, tiles)
  expect(mesh.material).toMatchObject({ opacity: 1, transparent: false, depthWrite: true })
  expect(mesh.material.color.getHexString()).toBe(tiles.color.getHexString())
  expect(mesh.material.map).toBe(map)
  expect(mesh.material.roughness).toBe(tiles.roughness)
  const disposed = [vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material, 'dispose')]
  disposeGeometry(mesh)
  for (const spy of disposed) expect(spy).toHaveBeenCalledOnce()
  expect(releaseMap).not.toHaveBeenCalled()
})

it.each([1.4, 2, 2.4])('U形口宽%s米时外圈合并为单层且保留店内空洞', (width) => {
  const l = 3 - width / 2,
    r = 3 + width / 2
  const boundary: [number, number][] = [
    [0, 0],
    [6, 0],
    [6, 6],
    [r, 6],
    [r, 2],
    [l, 2],
    [l, 6],
    [0, 6],
  ]
  for (const ring of [boundary, [...boundary].reverse()]) {
    const mesh = contextFloor({ ...rectangleSpace(6, 6, 3), boundary: ring }, 'side_hall')
    const ray = new THREE.Raycaster(
      new THREE.Vector3(width > 2 ? 2.7 : 2.8, 2, 4.017),
      new THREE.Vector3(0, -1, 0),
    )
    expect(ray.intersectObject(mesh)).toHaveLength(1)
    ray.ray.origin.x = 3.1
    expect(ray.intersectObject(mesh)).toHaveLength(width > 2 ? 0 : 1)
    ray.ray.origin.set(1, 2, 4.017)
    expect(ray.intersectObject(mesh)).toHaveLength(0)
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
})

it('最大200点轮廓仍生成有限的闭合地面实体', () => {
  const boundary: [number, number][] = Array.from({ length: 200 }, (_, i) => [
    10 + 10 * Math.cos((i * Math.PI) / 100),
    10 + 10 * Math.sin((i * Math.PI) / 100),
  ])
  const start = performance.now()
  const mesh = contextFloor({ ...rectangleSpace(20, 20, 3), boundary }, 'side_hall')
  console.info(
    `200点外圈构造 ${Math.round(performance.now() - start)}ms，${mesh.geometry.getAttribute('position').count / 3}三角面`,
  )
  assertClosed(mesh.geometry)
  expect(mesh.geometry.getAttribute('position').count).toBeLessThan(100000)
  expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(0)
  mesh.geometry.dispose()
  mesh.material.dispose()
})

it.each([0.12, 0.5])('最大200点凹轮廓径差%s米保持紧凑实体', (delta) => {
  const boundary: [number, number][] = Array.from({ length: 200 }, (_, i) => {
    const r = 8 - (i % 2) * delta,
      a = (i * Math.PI) / 100
    return [
      Math.round((10 + r * Math.cos(a)) * 1000) / 1000,
      Math.round((10 + r * Math.sin(a)) * 1000) / 1000,
    ]
  })
  const mesh = contextFloor({ ...rectangleSpace(20, 20, 3), boundary }, 'side_hall')
  assertClosed(mesh.geometry)
  expect(mesh.geometry.getAttribute('position').count).toBeLessThan(100000)
  const ray = new THREE.Raycaster(new THREE.Vector3(10, 2, 10), new THREE.Vector3(0, -1, 0))
  expect(ray.intersectObject(mesh)).toHaveLength(0)
  mesh.geometry.dispose()
  mesh.material.dispose()
})
