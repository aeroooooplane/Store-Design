import * as THREE from 'three'
import { wallBaseFinishAppearance } from '@store/shared'
import type { SiStyle } from '@store/shared'

/** A rendering approximation of the SI1 matte silver sample, not a manual PBR specification. */
export const WALL_ENVIRONMENT_GAIN = { 'SI1.0': 4, 'SI2.0': 1 } as const

/** The existing SI metal path, shared by room walls, bases and the facade body. */
export function wallMetalMaterial(si: SiStyle): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial(wallBaseFinishAppearance(si))
  if (si !== 'SI1.0') return material
  const gain = WALL_ENVIRONMENT_GAIN[si]
  material.onBeforeRender = (_renderer, scene) => {
    // Three's implicit scene environment replaces material.envMapIntensity. An explicit
    // reference makes this gain local; the texture still belongs to the scene and is reused.
    if (material.envMap !== scene.environment) {
      material.envMap = scene.environment
      material.needsUpdate = true
    }
    material.envMapIntensity = scene.environmentIntensity * gain
    material.envMapRotation.copy(scene.environmentRotation)
  }
  return material
}
