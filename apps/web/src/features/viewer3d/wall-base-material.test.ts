// @vitest-environment jsdom

import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { rectangleSpace, wallBaseFinishAppearance } from '@store/shared'
import { wallMetalMaterial } from './wall-base-material.ts'
import { buildFacade3d } from './facade-3d.ts'
import { buildCeiling } from './ceiling-3d.ts'
import { disposeRoomMaterials, roomMaterials } from './render-look.ts'

const standardKey = new THREE.MeshStandardMaterial().customProgramCacheKey()
const panelKey = wallMetalMaterial('SI1.0').customProgramCacheKey()

function expectPanel(material: THREE.MeshStandardMaterial, si: 'SI1.0' | 'SI2.0') {
  const { color, roughness, metalness } = wallBaseFinishAppearance(si)
  expect(material.color.getHexString()).toBe(color.slice(1))
  expect(material).toMatchObject({ roughness, metalness, envMap: null, envMapIntensity: 1 })
  expect(material.customProgramCacheKey()).toBe(panelKey)
}

describe('两套 SI 的磨砂弱反光', () => {
  it.each(['SI1.0', 'SI2.0'] as const)('%s 仅限制镜面高光，保留标准漫反射和场景环境', (si) => {
    const material = wallMetalMaterial(si)
    expectPanel(material, si)
    expect(panelKey).not.toBe(standardKey)
    const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader }
    material.onBeforeCompile(
      shader as Parameters<typeof material.onBeforeCompile>[0],
      {} as THREE.WebGLRenderer,
    )
    expect(shader.fragmentShader).toContain('reflectedLight.directSpecular = vec3(0.0)')
    expect(shader.fragmentShader).toContain('panelReflection / (1.0 + panelPeak / panelLimit)')
    expect(shader.fragmentShader).toContain('max(0.008, 0.18 * max(diffuseColor.r')
    expect(shader.fragmentShader).toContain(
      'reflectedLight.directDiffuse + reflectedLight.indirectDiffuse',
    )
    expect(Object.hasOwn(material, 'onBeforeRender')).toBe(false)
    material.dispose()
  })

  it('原墙和金属基层共用同一反光规则，白色石膏与地砖保留标准材质', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      for (const si of ['SI1.0', 'SI2.0'] as const) {
        const materials = roomMaterials(si, 'side_hall', rectangleSpace(6, 4, 3))
        expectPanel(materials.wall, si)
        expectPanel(materials.partition, si)
        expect(materials.gypsum.customProgramCacheKey()).toBe(standardKey)
        expect(materials.floor.customProgramCacheKey()).not.toBe(panelKey)
        expect(materials.gypsum).toMatchObject({ metalness: 0, roughness: 0.93 })
        expect(materials.gypsum.color.getHexString()).toBe('f3f2ee')
        disposeRoomMaterials(materials)
      }
    } finally {
      vi.restoreAllMocks()
    }
  })
})

it('门头主体接入同一局部反射，灯带和字标自身材质不接入', () => {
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
        if (node.userData['facadeFinish'] === 'panel') {
          panels++
          expectPanel(material, si)
        } else expect(material.customProgramCacheKey()).not.toBe(panelKey)
      }
    })
    expect(panels).toBeGreaterThan(0)
  }
})

it.each(['SI1.0', 'SI2.0'] as const)(
  '%s 外侧SI顶盖与墙面同源，灯槽与内侧白天花保留原材质',
  (si) => {
    const ceiling = buildCeiling(rectangleSpace(8, 6, 3.2), 'side_hall', si)
    let caps = 0
    ceiling.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial))
        return
      const material = node.material
      if (node.userData['ceilingFinish'] === 'cap') {
        caps++
        expectPanel(material, si)
      } else {
        expect(material.customProgramCacheKey()).not.toBe(panelKey)
        if (node.userData['ceilingFinish'] === 'gypsum')
          expect(material).toMatchObject({ metalness: 0, roughness: 0.78, emissiveIntensity: 0.45 })
      }
    })
    expect(caps).toBeGreaterThan(0)
  },
)
