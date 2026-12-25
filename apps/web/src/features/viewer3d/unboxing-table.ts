import type * as THREE from 'three'
import { attachedStools, EDGE_UNBOXING_ID, type LayoutItem } from '@store/shared'
import { extractPart, unboxingStool } from './unboxing-stool.ts'

type Desk = Pick<LayoutItem, 'function' | 'assetId' | 'hideStools' | 'placeholder'>

// 合批后不能按节点显隐。按每一款原桌的局部坐标（米）排除整张凳的三角面，
// 保留跨越座区的桌面、桌脚与桌体原点。白模与材质模型使用相同的分界。
function stoolRegion(id: Desk['assetId']): ((p: THREE.Vector3) => boolean) | undefined {
  switch (id) {
    case 'asset-1788391':
      return (p) => Math.abs(p.z) > 0.6
    case 'asset-666964':
      return (p) => p.x > 0.025
    case 'asset-16469753':
    case 'asset-41277543':
      return (p) => Math.abs(p.x) < 0.61 && Math.abs(p.z) > 0.33 && p.y < 0.83
    default:
      return undefined
  }
}
export async function tableModel(
  model: THREE.Object3D,
  item: Desk,
  loadStoolSource: () => Promise<THREE.Object3D | null>,
) {
  if (item.function !== 'unboxing_table' || item.placeholder)
    return unboxingStool(model, item.assetId)
  const region = item.hideStools && stoolRegion(item.assetId)
  if (region) return extractPart(model, 'desk', region, false, true)
  const copy = model.clone(true)
  if (item.assetId === EDGE_UNBOXING_ID && !item.hideStools) {
    // 边桌原文件只有桌体。配凳加载失败时仍保留原桌。
    const source = await loadStoolSource().catch(() => null)
    if (source)
      for (const seat of attachedStools(item)) {
        const stool = unboxingStool(source, 'asset-90000617')
        stool.position.x += seat.x
        stool.position.z += seat.z
        copy.add(stool)
      }
  }
  return copy
}
