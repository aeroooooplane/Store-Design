import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { Fixture, LayoutItem } from '@store/shared'
import { fixtureSceneMeshes, pickVisibleFixture } from './fixture-scene.ts'

const wall: Fixture = {
  id: 'wall-2',
  kind: 'hollow_partition',
  cx: 2,
  cz: 2,
  w: 2,
  d: 2,
  h: 3,
  finish: 'matte_white_gypsum',
  outline: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0],
    [0, 0],
    [0, 0.5],
    [-0.5, 0.5],
  ],
}
const material = new THREE.MeshBasicMaterial()
const fromTop = (x: number, z: number) =>
  new THREE.Raycaster(new THREE.Vector3(x, 4, z), new THREE.Vector3(0, -1, 0))

describe('多边形墙面基层的三维实体和点选', () => {
  it('只有实际轮廓被选中，凹角保持空白，材质和构件 ID 保留', () => {
    const solids = fixtureSceneMeshes([wall], [], material)
    const layer = new THREE.Group().add(...solids)
    expect(solids).toHaveLength(1)
    expect(solids[0]?.userData).toMatchObject({
      fixtureId: 'wall-2',
      wallBaseFinish: 'matte_white_gypsum',
    })
    expect(pickVisibleFixture(fromTop(1.5, 2.5), layer, [])).toBe(wall.id)
    expect(pickVisibleFixture(fromTop(2.5, 2.5), layer, [])).toBeNull()
    const obstruction = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), material)
    obstruction.position.set(1.5, 3.5, 2.5)
    expect(pickVisibleFixture(fromTop(1.5, 2.5), layer, [obstruction])).toBeNull()
  })

  it('配件柜穿过基层实面时保留真实开槽，柜外仍能选中', () => {
    const cabinet: LayoutItem = {
      id: 'cab',
      assetId: null,
      function: 'side_cabinet',
      name: '柜',
      cx: 1.4,
      cz: 2.4,
      w: 0.4,
      d: 0.5,
      h: 3.2,
      rotation: 0,
      placeholder: true,
      locked: false,
    }
    const layer = new THREE.Group().add(...fixtureSceneMeshes([wall], [cabinet], material))
    expect(pickVisibleFixture(fromTop(1.4, 2.4), layer, [])).toBeNull()
    expect(pickVisibleFixture(fromTop(1.8, 2.4), layer, [])).toBe(wall.id)
  })
})
