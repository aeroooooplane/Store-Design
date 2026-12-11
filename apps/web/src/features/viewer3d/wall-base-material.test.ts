import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { rectangleSpace } from '@store/shared'
import { wallMetalMaterial } from './wall-base-material.ts'
import { buildFacade3d } from './facade-3d.ts'
import { buildCeiling } from './ceiling-3d.ts'
import { disposeRoomMaterials, roomMaterials } from './render-look.ts'

function draw(material: THREE.MeshStandardMaterial, scene: THREE.Scene) {
  material.onBeforeRender(
    {} as THREE.WebGLRenderer,
    scene,
    new THREE.PerspectiveCamera(),
    new THREE.BufferGeometry(),
    new THREE.Object3D(),
    new THREE.Group(),
  )
}
describe('SI1金属局部环境反射', () => {
  it('在环境延迟加载与替换时复用场景贴图，逐帧不重复变更着色程序', () => {
    const scene = new THREE.Scene(),
      material = wallMetalMaterial('SI1.0')
    scene.environmentIntensity = 0.25
    draw(material, scene)
    expect(material.envMap).toBeNull()
    const texture = new THREE.Texture(),
      dispose = vi.spyOn(texture, 'dispose')
    scene.environment = texture
    scene.environmentRotation.set(0, 0.4, 0)
    draw(material, scene)
    expect(material.envMap).toBe(texture)
    expect(material.envMapIntensity).toBe(1)
    expect(material.envMapRotation.equals(scene.environmentRotation)).toBe(true)
    const version = material.version
    draw(material, scene)
    expect(material.version).toBe(version)
    expect(scene.environmentIntensity).toBe(0.25)
    const replacement = new THREE.Texture()
    scene.environment = replacement
    draw(material, scene)
    expect(material.envMap).toBe(replacement)
    expect(material.version).toBe(version + 1)
    material.dispose()
    expect(dispose).not.toHaveBeenCalled()
    scene.environment = null
    draw(material, scene)
    expect(material.envMap).toBeNull()
  })
  it('原墙与基层复用同一材质入口，保留基色和漫反射；石膏和SI2仍用原路径', () => {
    const scene = new THREE.Scene()
    scene.environment = new THREE.Texture()
    scene.environmentIntensity = 0.25
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    for (const si of ['SI1.0', 'SI2.0'] as const) {
      const materials = roomMaterials(si, 'side_hall', rectangleSpace(6, 4, 3))
      for (const material of [materials.wall, materials.partition]) {
        draw(material, scene)
        if (si === 'SI1.0') {
          expect(material.envMap).toBe(scene.environment)
          expect(1 - material.metalness).toBeGreaterThan(1 - 0.32)
          expect(material.color.getHexString()).toBe('999c9e')
        } else {
          expect(material.envMap).toBeNull()
          expect(material).toMatchObject({ metalness: 0.2, roughness: 0.55, envMapIntensity: 1 })
        }
      }
      draw(materials.gypsum, scene)
      expect(materials.gypsum.envMap).toBeNull()
      expect(materials.gypsum).toMatchObject({ metalness: 0, roughness: 0.93, envMapIntensity: 1 })
      expect(materials.gypsum.color.getHexString()).toBe('f3f2ee')
      disposeRoomMaterials(materials)
    }
    vi.restoreAllMocks()
  })
})

it('门头主体接入同一局部反射，灯带和字标自身材质不接入', () => {
  const scene = new THREE.Scene()
  scene.environment = new THREE.Texture()
  scene.environmentIntensity = 0.25
  for (const si of ['SI1.0', 'SI2.0'] as const) {
    const space = {
      ...rectangleSpace(8, 6, 3.2),
      facade: {
        a: [8, 0] as [number, number],
        b: [8, 6] as [number, number],
        openingWidth: 2.5,
        clearHeight: 2.6,
        fasciaHeight: 0.6,
        screenInset: 0.05,
      },
    }
    const facade = buildFacade3d(space, si, 'domestic')!
    let panels = 0
    facade.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue
        draw(material, scene)
        if (node.userData['facadeFinish'] === 'panel') {
          panels++
          expect(material.envMap).toBe(si === 'SI1.0' ? scene.environment : null)
        } else expect(material.envMap).toBeNull()
      }
    })
    expect(panels).toBeGreaterThan(0)
  }
})

it.each(['SI1.0', 'SI2.0'] as const)(
  '%s 外侧SI顶盖与墙面同源，灯槽与内侧白天花保留原材质',
  (si) => {
    const scene = new THREE.Scene()
    scene.environment = new THREE.Texture()
    scene.environmentIntensity = 0.25
    const ceiling = buildCeiling(rectangleSpace(8, 6, 3.2), 'side_hall', si)
    let caps = 0
    ceiling.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial))
        return
      const material = node.material
      draw(material, scene)
      if (node.userData['ceilingFinish'] === 'cap') {
        caps++
        expect(material.envMap).toBe(si === 'SI1.0' ? scene.environment : null)
        expect(material.color.getHexString()).toBe(si === 'SI1.0' ? '999c9e' : '48443f')
      } else {
        expect(material.envMap).toBeNull()
        if (node.userData['ceilingFinish'] === 'gypsum')
          expect(material).toMatchObject({ metalness: 0, roughness: 0.78, emissiveIntensity: 0.45 })
      }
    })
    expect(caps).toBeGreaterThan(0)
  },
)
