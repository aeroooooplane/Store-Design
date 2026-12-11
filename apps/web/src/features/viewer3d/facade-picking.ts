import { Mesh } from 'three'
import type { Object3D, Raycaster } from 'three'

function nearestSurface(ray: Raycaster, root: Object3D) {
  root.updateWorldMatrix(true, true)
  const meshes: Object3D[] = []
  root.traverseVisible((object) => {
    if (object instanceof Mesh) meshes.push(object)
  })
  return ray.intersectObjects(meshes, false)[0]?.distance ?? Infinity
}

/** A visible face can be clicked from outside or inside, respecting other scene geometry. */
export function hitsVisibleFacade(
  ray: Raycaster,
  facade: Object3D,
  occluders: readonly Object3D[],
): boolean {
  if (!facade.visible || !facade.children.length) return false
  const distance = nearestSurface(ray, facade)
  return (
    Number.isFinite(distance) &&
    !occluders.some((root) => nearestSurface(ray, root) + 0.0001 < distance)
  )
}
