import * as THREE from 'three'
import { locatePoint, signedArea, wallContours } from '@store/shared'
import type { Point, ShopType, Space } from '@store/shared'

/** Extrude the joined wall footprint into a solid, with the entrance and open edges left clear. */
export function boundaryWallMesh(space: Space, shop: ShopType, material: THREE.Material) {
  const geometry = boundaryWallGeometry(space, shop)
  if (!geometry) return null
  const mesh = new THREE.Mesh(geometry, material)
  mesh.userData['surface'] = 'wall'
  mesh.userData['boundaryWall'] = true
  return mesh
}

export function boundaryWallGeometry(
  space: Space,
  shopType: ShopType,
): THREE.BufferGeometry | null {
  const rings = wallContours(space, shopType)
  if (!rings.length) return null
  const outers = rings.filter((r) => signedArea(r) > 0),
    holes = rings.filter((r) => signedArea(r) < 0)
  const vectors = (ring: readonly Point[]) => ring.map(([x, z]) => new THREE.Vector2(x, -z))
  const shapes = outers.map((ring) => new THREE.Shape(vectors(ring)))
  for (const hole of holes) {
    const hosts = outers
      .map((ring, i) => ({ ring, i }))
      .filter(({ ring }) => locatePoint(hole[0]!, ring, 1e-7) !== 'outside')
      .sort((a, b) => Math.abs(signedArea(a.ring)) - Math.abs(signedArea(b.ring)))
    if (hosts[0]) shapes[hosts[0].i]!.holes.push(new THREE.Path(vectors(hole)))
  }
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: space.height,
    bevelEnabled: false,
    steps: 1,
  })
  geometry.rotateX(-Math.PI / 2)
  return geometry
}
