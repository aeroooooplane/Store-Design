import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { hitsVisibleFacade } from './facade-picking.ts'

function scene() {
  const boxAt = (z: number) => {
    const mesh = new Mesh(new BoxGeometry(2, 1, 0.2), new MeshBasicMaterial())
    mesh.position.z = z
    return mesh
  }
  const facade = new Group().add(new Group().add(boxAt(0)))
  const blockers = new Group()
  const ray = new Raycaster(new Vector3(0, 0, 5), new Vector3(0, 0, -1))
  return { facade, blockers, ray, boxAt }
}

describe('picking a 3D facade', () => {
  it('hits nested visible panels but misses outside the model or while it is hidden', () => {
    const { facade, blockers, ray } = scene()
    expect(hitsVisibleFacade(ray, facade, [blockers])).toBe(true)
    ray.ray.origin.x = 2
    expect(hitsVisibleFacade(ray, facade, [blockers])).toBe(false)
    ray.ray.origin.x = 0
    facade.visible = false
    expect(hitsVisibleFacade(ray, facade, [blockers])).toBe(false)
  })

  it('gives foreground geometry priority and ignores hidden or farther surfaces', () => {
    const { facade, blockers, ray, boxAt } = scene()
    const near = boxAt(1)
    blockers.add(near, boxAt(-1))
    expect(hitsVisibleFacade(ray, facade, [blockers])).toBe(false)
    near.visible = false
    expect(hitsVisibleFacade(ray, facade, [blockers])).toBe(true)
  })
})
