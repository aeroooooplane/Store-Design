import * as THREE from 'three'
import { fixtureOutline, fixtureSolids } from '@store/shared'
import type { Fixture, LayoutItem } from '@store/shared'
import { prism } from './scene-geometry.ts'

export function fixtureSceneMeshes(
  fixtures: readonly Fixture[],
  items: readonly LayoutItem[],
  material: THREE.Material,
) {
  return fixtures.flatMap((fixture) =>
    fixtureSolids(fixture, items).map(({ rect, polygon, bottom, top }) => {
      const height = top - bottom
      const geometry = polygon
        ? prism(polygon, bottom, height)
        : new THREE.BoxGeometry(rect.maxX - rect.minX, height, rect.maxZ - rect.minZ)
      if (!polygon) {
        geometry.translate(
          (rect.minX + rect.maxX) / 2,
          bottom + height / 2,
          (rect.minZ + rect.maxZ) / 2,
        )
      }
      const mesh = new THREE.Mesh(geometry, material)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData['surface'] = 'partition'
      mesh.userData['wallBaseFinish'] = fixture.finish
      mesh.userData['fixtureId'] = fixture.id
      return mesh
    }),
  )
}

function meshes(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true)
  const visible: THREE.Object3D[] = []
  root.traverseVisible((object) => {
    if (object instanceof THREE.Mesh) visible.push(object)
  })
  return visible
}

/** Only the nearest visible solid segment can open the fixture's properties. */
export function pickVisibleFixture(
  ray: THREE.Raycaster,
  fixtures: THREE.Object3D,
  occluders: readonly THREE.Object3D[],
): string | null {
  const hit = ray.intersectObjects(meshes(fixtures), false)[0]
  const id: unknown = hit?.object.userData['fixtureId']
  if (!hit || typeof id !== 'string') return null
  const blocked = occluders.some((root) => {
    const other = ray.intersectObjects(meshes(root), false)[0]
    return other && other.distance < hit.distance - 0.0001
  })
  return blocked ? null : id
}

export function fixtureSelectionLine(fixture: Fixture) {
  const points = fixtureOutline(fixture).map(([x, z]) => new THREE.Vector3(x, fixture.h + 0.003, z))
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  const material = new THREE.LineBasicMaterial({ color: '#d2a42c' })
  return new THREE.LineLoop(geometry, material)
}
