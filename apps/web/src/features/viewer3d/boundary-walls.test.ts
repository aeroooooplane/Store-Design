import * as THREE from 'three'
import { expect, it, vi } from 'vitest'
import { rectangleSpace, wallSegments } from '@store/shared'
import { buildRoom } from './room-builder.ts'
import { disposeRoomMaterials, RENDER_LOOK, roomMaterials } from './render-look.ts'

it('所有实际边界段按层高展示，保留入口、开边及平面范围；矮柱不被拉高', () => {
  const space = {
    ...rectangleSpace(8, 6, 3.2),
    entrances: [
      { a: [3, 6] as [number, number], b: [5, 6] as [number, number], kind: 'main' as const },
    ],
    openEdges: [{ a: [8, 1] as [number, number], b: [8, 2] as [number, number] }],
    obstacles: [
      {
        kind: 'column' as const,
        label: '矮柱',
        polygon: [
          [1, 1],
          [1.5, 1],
          [1.5, 1.5],
          [1, 1.5],
        ] as [number, number][],
        height: 1.2,
      },
    ],
  }
  const before = structuredClone(space)
  const room = new THREE.Group()
  buildRoom(room, space, 'side_hall', new THREE.MeshStandardMaterial())
  const walls = room.children.filter((mesh) => mesh.userData['boundaryWall']) as THREE.Mesh[]
  expect(walls).toHaveLength(1)
  for (const mesh of walls) {
    mesh.geometry.computeBoundingBox()
    expect(mesh.geometry.boundingBox!.max.y + mesh.position.y).toBeCloseTo(3.2)
    expect(mesh.geometry.boundingBox!.min.y + mesh.position.y).toBeCloseTo(0)
    expect(mesh.geometry.boundingBox!.min.x).toBeCloseTo(-0.2)
    expect(mesh.geometry.boundingBox!.max.x).toBeCloseTo(8.2)
    const ray = (origin: THREE.Vector3, direction: THREE.Vector3) =>
      new THREE.Raycaster(origin, direction).intersectObject(mesh)
    mesh.updateMatrixWorld(true)
    expect(
      ray(new THREE.Vector3(4, 1, 7), new THREE.Vector3(0, 0, -1))[0]?.distance,
    ).toBeGreaterThan(6)
    expect(
      ray(new THREE.Vector3(9, 1, 1.5), new THREE.Vector3(-1, 0, 0))[0]?.distance,
    ).toBeGreaterThan(8)
    expect(mesh.castShadow).toBe(false)
  }
  const obstacle = room.children.find(
    (mesh) => mesh.userData['surface'] === 'wall' && !mesh.userData['boundaryWall'],
  ) as THREE.Mesh
  obstacle.geometry.computeBoundingBox()
  expect(obstacle.geometry.boundingBox!.max.y).toBeCloseTo(1.2)
  expect(space).toEqual(before)
})

it.each(['SI1.0', 'SI2.0'] as const)('%s 的边界墙使用对应的不透明墙色', (si) => {
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const space = rectangleSpace(8, 6, 3.2)
  const materials = roomMaterials(si, 'side_hall', space)
  try {
    const room = new THREE.Group()
    buildRoom(room, space, 'side_hall', materials.wall)
    const wall = room.children.find((mesh) => mesh.userData['boundaryWall']) as THREE.Mesh
    expect(wall.material).toBe(materials.wall)
    expect(materials.wall).toMatchObject({ transparent: false, opacity: 1, depthWrite: true })
    expect(materials.wall.color.getHexString()).toBe(RENDER_LOOK.walls[si].color.slice(1))
  } finally {
    disposeRoomMaterials(materials)
    canvas.mockRestore()
  }
})

it('修改成中岛时按当前节点的实际开口生成墙体', () => {
  const base = rectangleSpace(8, 6, 3.2)
  const space = { ...base, shopType: 'island' as const }
  expect(wallSegments(space, 'island')).toEqual(wallSegments(base, 'side_hall'))
  const room = new THREE.Group()
  buildRoom(room, space, 'island', new THREE.MeshStandardMaterial())
  expect(room.children.some((mesh) => mesh.userData['boundaryWall'])).toBe(true)
})

it('中岛店原本没有实际边界墙，不凭空添加围墙', () => {
  const room = new THREE.Group()
  buildRoom(room, rectangleSpace(8, 6, 3.2), 'island', new THREE.MeshStandardMaterial())
  expect(room.children.some((mesh) => mesh.userData['boundaryWall'])).toBe(false)
})
