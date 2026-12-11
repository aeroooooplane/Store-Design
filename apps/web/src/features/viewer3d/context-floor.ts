import * as THREE from 'three'
import { MODEL_BOUNDARY_MARGIN_M } from '@store/shared'
import type { ShopType, Space } from '@store/shared'
import { floorConstruction } from './floor-construction.ts'
import { contextFloorSolid } from './context-floor-solid.ts'

/** The 1 m visual floor extension follows the perimeter, excluding the shop floor.
 * Corner mitres do not expand the model's separate 1 m legal-distance limit.
 */
export function contextFloor(
  space: Space,
  shopType: ShopType,
): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const { thickness, contextTop } = floorConstruction(shopType)
  const geometry = contextFloorSolid(
    space.boundary,
    MODEL_BOUNDARY_MARGIN_M,
    contextTop - thickness,
    thickness,
  )
  const positions = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < positions.count; i++) uv.setXY(i, positions.getX(i), -positions.getZ(i))
  const material = new THREE.MeshStandardMaterial()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.userData['surface'] = 'floor'
  mesh.userData['contextFloor'] = true
  mesh.userData['ownsMaterial'] = true
  mesh.receiveShadow = true
  return mesh
}

/** Reuse the floor texture without owning it; the closed slab owns only its material. */
export function matchContextFloor(
  extension: THREE.MeshStandardMaterial,
  tiles: THREE.MeshStandardMaterial,
) {
  extension.color.copy(tiles.color)
  extension.roughness = tiles.roughness
  if (extension.map !== tiles.map) {
    extension.map = tiles.map
    extension.needsUpdate = true
  }
}
