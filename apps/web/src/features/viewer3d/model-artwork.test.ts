import * as THREE from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { modelArtworkFace } from './model-artwork.ts'

afterEach(() => vi.restoreAllMocks())
const artwork = {
  fileId: '00000000-0000-4000-8000-000000000001',
  name: '画面',
  width: 800,
  height: 1200,
  fit: 'contain' as const,
}
const bounds = { minX: -1, maxX: 1, minY: 0.2, maxY: 1.2, depth: 0.04 }
it('完整显示保留画面比例，贴图只在正面；同图实例共享加载并正确释放', async () => {
  const texture = new THREE.Texture(document.createElement('img'))
  const dispose = vi.spyOn(texture, 'dispose')
  const load = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockResolvedValue(texture)
  const a = modelArtworkFace(artwork, '+Z', bounds)
  const b = modelArtworkFace(artwork, '-X', bounds)
  await Promise.all([a.loaded, b.loaded])
  const picture = a.plane.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  expect(picture.geometry.parameters.width).toBeCloseTo(2 / 3)
  expect(picture.geometry.parameters.height).toBe(1)
  expect(picture.material.side).toBe(THREE.FrontSide)
  expect(a.plane.position.z).toBeCloseTo(0.043)
  expect(b.plane.position.x).toBeCloseTo(-0.043)
  expect(load).toHaveBeenCalledTimes(1)
  a.dispose()
  await Promise.resolve()
  expect(dispose).not.toHaveBeenCalled()
  b.dispose()
  await Promise.resolve()
  expect(dispose).toHaveBeenCalledTimes(1)
})
it('铺满仅裁切UV，不拉伸纹理，也不修改共用纹理参数', async () => {
  const texture = new THREE.Texture(document.createElement('img'))
  vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockResolvedValue(texture)
  const face = modelArtworkFace({ ...artwork, fit: 'cover' }, '+Z', bounds)
  await face.loaded
  const picture = face.plane.children[0] as THREE.Mesh<THREE.PlaneGeometry>
  expect(picture.geometry.parameters).toMatchObject({ width: 2, height: 1 })
  expect(picture.geometry.getAttribute('uv').getY(0)).toBeCloseTo(2 / 3)
  expect(texture.repeat.toArray()).toEqual([1, 1])
  face.dispose()
})
