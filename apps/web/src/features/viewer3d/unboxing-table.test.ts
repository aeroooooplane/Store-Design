import { expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { EDGE_UNBOXING_ID } from '@store/shared'
import { tableModel } from './unboxing-table.ts'

function block(x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1))
  mesh.position.set(x, y, z)
  return mesh
}
const desk = { function: 'unboxing_table' as const, placeholder: false }
it.each(['asset-1788391', 'asset-666964', 'asset-16469753', 'asset-41277543'])(
  '隐藏原配凳保持原点和同款其他桌不变 %s',
  async (assetId) => {
    const model = new THREE.Group()
    const table = block(-0.22, 0.88, 0)
    model.add(table, assetId === 'asset-666964' ? block(0.3, 0.4, 0) : block(-0.3, 0.4, 0.88))
    const load = vi.fn(async () => null)
    const hidden = await tableModel(model, { ...desk, assetId, hideStools: true }, load)
    expect(hidden.children).toHaveLength(1)
    expect(hidden.children[0]!.position).toEqual(table.position)
    expect((await tableModel(model, { ...desk, assetId }, load)).children).toHaveLength(2)
    expect(model.children).toHaveLength(2)
    expect(load).not.toHaveBeenCalled()
  },
)
it('SI2 边桌默认补两凳，隐藏时不再加载', async () => {
  const item = { ...desk, assetId: EDGE_UNBOXING_ID }
  const model = new THREE.Group().add(block(0, 0.9, 0))
  const load = vi.fn(async () => new THREE.Group().add(block(-0.3, 0.4, 0.5)))
  const visible = await tableModel(model, item, load)
  expect(visible.children).toHaveLength(3)
  expect(
    visible.children.slice(1).map((s) =>
      new THREE.Box3()
        .setFromObject(s)
        .getCenter(new THREE.Vector3())
        .toArray()
        .map((n) => Math.round(n * 1000)),
    ),
  ).toEqual([
    [-400, 50, 550],
    [400, 50, 550],
  ])
  expect((await tableModel(model, { ...item, hideStools: true }, load)).children).toHaveLength(1)
  expect(load).toHaveBeenCalledTimes(1)
  expect(model.children).toHaveLength(1)
})
