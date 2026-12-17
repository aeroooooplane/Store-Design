import * as THREE from 'three'
import { wallBaseFinishAppearance } from '@store/shared'
import type { SiStyle } from '@store/shared'

// Apply the approved sheen after Three has accumulated direct and environment lighting.
// Scale all channels together so bright reflections roll off without changing hue.
const lightingEnd = '#include <lights_fragment_end>'
const weakReflection = `${lightingEnd}
  reflectedLight.directSpecular = vec3(0.0);
  vec3 panelReflection = reflectedLight.indirectSpecular;
  float panelPeak = max(panelReflection.r, max(panelReflection.g, panelReflection.b));
  float panelLimit = max(0.008, 0.18 * max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
  reflectedLight.indirectSpecular = panelReflection / (1.0 + panelPeak / panelLimit);
`

/** Both finishes share the standard scene environment and a single shader variant. */
export function wallMetalMaterial(si: SiStyle): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial(wallBaseFinishAppearance(si))
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(lightingEnd, weakReflection)
  }
  material.customProgramCacheKey = () => 'si-wall-weak-reflection-v1'
  return material
}
