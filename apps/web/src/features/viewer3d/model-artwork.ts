import * as THREE from 'three'
import { facingAfter } from '@store/shared'
import type { FrontAxis, ModelArtwork } from '@store/shared'
import { apiHref } from '../../api/deployment.ts'

const images = new Map<string, { refs: number; ready: Promise<THREE.Texture> }>()
export function acquireArtwork(fileId: string) {
  let record = images.get(fileId)
  if (!record) {
    const ready = new THREE.TextureLoader()
      .loadAsync(apiHref(`/api/v1/model-artwork/${fileId}`))
      .then((texture) => {
        texture.colorSpace = THREE.SRGBColorSpace
        texture.generateMipmaps = false
        texture.minFilter = THREE.LinearFilter
        return texture
      })
    record = { refs: 0, ready }
    images.set(fileId, record)
  }
  record.refs++
  const held = record
  let released = false
  return {
    ready: held.ready,
    release() {
      if (released) return
      released = true
      held.refs--
      if (!held.refs) {
        images.delete(fileId)
        void held.ready.then(
          (t) => t.dispose(),
          () => undefined,
        )
      }
    },
  }
}

export interface ArtworkBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  depth: number
}

/** Place an instance-owned front face; neither the catalogue mesh nor its shared materials change. */
export function modelArtworkFace(
  artwork: ModelArtwork,
  front: FrontAxis | null,
  bounds: ArtworkBounds,
) {
  const width = bounds.maxX - bounds.minX,
    height = bounds.maxY - bounds.minY
  const group = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ color: '#111111', toneMapped: false }),
  )
  group.userData['wallPicture'] = true
  let w = width,
    h = height
  const sourceAspect = artwork.width / artwork.height,
    targetAspect = width / height
  if (artwork.fit === 'contain') {
    if (sourceAspect > targetAspect) h = width / sourceAspect
    else w = height * sourceAspect
  }
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material)
  if (artwork.fit === 'cover') {
    const uv = picture.geometry.getAttribute('uv')
    const x = Math.min(1, targetAspect / sourceAspect),
      y = Math.min(1, sourceAspect / targetAspect)
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * x, 0.5 + (uv.getY(i) - 0.5) * y)
  }
  picture.position.z = 0.001
  group.add(picture)
  const [fx, fz] = facingAfter(front && front !== 'any' ? front : '+Z', 0)
  const x = (bounds.minX + bounds.maxX) / 2,
    depth = bounds.depth + 0.003
  group.position.set(fz * x + fx * depth, (bounds.minY + bounds.maxY) / 2, -fx * x + fz * depth)
  group.rotation.y = Math.atan2(fx, fz)
  const held = acquireArtwork(artwork.fileId)
  let disposed = false
  const loaded = held.ready.then((texture) => {
    if (!disposed) {
      material.map = texture
      material.needsUpdate = true
    }
  })
  return {
    plane: group,
    loaded,
    dispose: () => {
      disposed = true
      held.release()
    },
  }
}
