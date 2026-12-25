import { expect, it } from 'vitest'
import * as THREE from 'three'
import { AssetSchema, unboxingStools, unboxingStoolSource, SI_SWAP } from '@store/shared'
import { unboxingStool } from './unboxing-stool.ts'
import { pickableSections } from '../workbench/ModelPicker.tsx'
it.each(unboxingStools())('独立坐凳按所属 SI 筛选、切换、拆分和复用网格 $id', (asset) => {
  expect(AssetSchema.parse(asset)).toEqual(asset)
  const first = asset.siFamily === 'SI1.0'
  expect(unboxingStoolSource(asset.id)).toBe(first ? 'asset-1788391' : 'asset-16469753')
  const sections = pickableSections(unboxingStools(), first ? 'SI1.0' : 'SI2.0', 'domestic')
  expect(sections.flatMap((s) => s.assets)).toEqual([asset])
  expect(SI_SWAP[first ? 'SI2.0' : 'SI1.0'][asset.id]).toEqual([
    first ? 'asset-90000617' : 'asset-90000616',
  ])
  const source = new THREE.Group()
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.5, 0.35))
  seat.position.set(-0.3, 0.25, first ? 0.88 : 0.59)
  source.add(seat, new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 0.8)))
  const a = unboxingStool(source, asset.id)
  const b = unboxingStool(source, asset.id)
  expect(
    new THREE.Box3()
      .setFromObject(a)
      .getCenter(new THREE.Vector3())
      .distanceTo(new THREE.Vector3(0, 0.25, 0)),
  ).toBeLessThan(1e-8)
  expect(a.children).toHaveLength(1)
  expect(a.children[0]).not.toBe(b.children[0])
  expect((a.children[0] as THREE.Mesh).geometry).toBe((b.children[0] as THREE.Mesh).geometry)
  expect(source.children).toHaveLength(2)
})
