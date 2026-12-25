import * as THREE from 'three'
import { unboxingStoolSource } from '@store/shared'

// 轻量 GLB 已按材质合批。按模型局部空间筛面，不改原缓存或材质。
// 每个来源的白模、材质模型分别只拆一次，实例继续共享顶点、贴图和索引。
const pieces = new WeakMap<THREE.Object3D, Map<string, THREE.Object3D>>()

export function extractPart(
  source: THREE.Object3D,
  key: string,
  contains: (point: THREE.Vector3) => boolean,
  center: boolean,
  exclude = false,
) {
  let cache = pieces.get(source)
  if (!cache) {
    cache = new Map()
    pieces.set(source, cache)
  }
  const found = cache.get(key)
  if (found) return found.clone(true)
  const result = new THREE.Group()
  const bounds = new THREE.Box3()
  const point = new THREE.Vector3()
  source.updateMatrixWorld(true)
  source.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return
    const geometry = mesh.geometry as THREE.BufferGeometry
    const pos = geometry.getAttribute('position')
    const index = geometry.index?.array
    const count = index?.length ?? pos.count
    const inside = new Uint8Array(pos.count)
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      if (contains(point)) inside[i] = 1
    }
    const keep: number[] = []
    for (let i = 0; i < count; i += 3) {
      const a = index?.[i] ?? i,
        b = index?.[i + 1] ?? i + 1,
        c = index?.[i + 2] ?? i + 2
      if (Boolean(inside[a] && inside[b] && inside[c]) !== exclude) keep.push(a, b, c)
    }
    if (!keep.length) return
    const copy = mesh.clone(false)
    copy.matrix.copy(mesh.matrixWorld)
    copy.matrix.decompose(copy.position, copy.quaternion, copy.scale)
    if (keep.length !== count) {
      const part = new THREE.BufferGeometry()
      for (const [name, attr] of Object.entries(geometry.attributes)) part.setAttribute(name, attr)
      part.setIndex(keep)
      const box = new THREE.Box3()
      for (const i of keep) box.expandByPoint(point.fromBufferAttribute(pos, i))
      part.boundingBox = box
      part.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
      copy.geometry = part
    }
    if (center)
      for (const i of keep)
        bounds.expandByPoint(point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld))
    result.add(copy)
  })
  if (!result.children.length) throw new Error('模型中未找到对应部件')
  if (center) {
    bounds.getCenter(point)
    result.position.set(-point.x, -bounds.min.y, -point.z)
  }
  cache.set(key, result)
  return result.clone(true)
}

export function unboxingStool(source: THREE.Object3D, id?: string | null) {
  const table = unboxingStoolSource(id)
  if (!table) return source.clone(true)
  // 面向桌子的前排左凳。两代桌的腿和座背高度不同。
  return extractPart(
    source,
    'stool',
    table === 'asset-1788391'
      ? (p) => p.z > 0.6 && p.x < 0
      : (p) => p.z > 0.33 && p.x < 0 && p.x > -0.61 && p.y < 0.83,
    true,
  )
}
