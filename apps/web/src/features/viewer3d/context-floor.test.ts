import * as THREE from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { rectangleSpace } from '@store/shared'
import { contextFloor, matchContextFloor } from './context-floor.ts'
import { disposeGeometry } from './scene-geometry.ts'

afterEach(() => vi.restoreAllMocks())
it('外扩一米，铺贴室内同款地砖并独立释放轮廓遮罩', () => {
  const context = new Proxy({}, { get: () => () => undefined, set: () => true })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as CanvasRenderingContext2D,
  )
  const space = rectangleSpace(8, 6, 3),
    before = structuredClone(space)
  const tiles = new THREE.MeshStandardMaterial({ color: '#bfbbb8', roughness: 0.45 })
  const map = new THREE.Texture()
  const disposeMap = vi.spyOn(map, 'dispose')
  tiles.map = map
  for (const shop of ['side_hall', 'island'] as const) {
    const mesh = contextFloor(space, shop)!
    mesh.geometry.computeBoundingBox()
    expect(mesh.geometry.boundingBox!.min.x).toBe(-1)
    expect(mesh.geometry.boundingBox!.max.x).toBe(9)
    expect(mesh.geometry.boundingBox!.min.z).toBe(-1)
    expect(mesh.geometry.boundingBox!.max.z).toBe(7)
    expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(shop === 'island' ? -0.03 : 0)
    matchContextFloor(mesh.material, tiles)
    expect(mesh.material).toMatchObject({ opacity: 1, transparent: false, depthWrite: true })
    expect(mesh.material.map).toBe(map)
    expect(mesh.material.color.getHexString()).toBe(tiles.color.getHexString())
    expect(mesh.material.roughness).toBe(tiles.roughness)
    expect(mesh.material.alphaMap?.channel).toBe(1)
    expect(mesh.material.alphaTest).toBe(0.5)
    const xyz = mesh.geometry.getAttribute('position')
    const tiledUv = mesh.geometry.getAttribute('uv')
    const maskUv = mesh.geometry.getAttribute('uv1')
    for (let i = 0; i < xyz.count; i++) {
      expect(tiledUv.getX(i)).toBeCloseTo(xyz.getX(i))
      expect(tiledUv.getY(i)).toBeCloseTo(-xyz.getZ(i))
      expect([0, 1]).toContain(maskUv.getX(i))
      expect([0, 1]).toContain(maskUv.getY(i))
    }
    const disposed = [
      vi.spyOn(mesh.geometry, 'dispose'),
      vi.spyOn(mesh.material, 'dispose'),
      vi.spyOn(mesh.material.alphaMap!, 'dispose'),
    ]
    disposeGeometry(mesh)
    for (const spy of disposed) expect(spy).toHaveBeenCalledTimes(1)
  }
  expect(disposeMap).not.toHaveBeenCalled()
  expect(space).toEqual(before)
})
