import * as THREE from 'three'
import type { LightboxProduct, Market } from '@store/shared'
import { lightboxCanvas } from '../workbench/lightbox/canvas.ts'
import { lightboxKey } from '../workbench/lightbox/recipe.ts'
const pool = new Map<string, { refs: number; ready: Promise<THREE.Texture> }>()
/** Identical product/aspect instances share one GPU texture, released with the last instance. */
export function acquireLightboxTexture(
  product: LightboxProduct,
  width: number,
  height: number,
  market: Market = 'domestic',
) {
  const key = lightboxKey(product, width, height, market)
  let record = pool.get(key)
  if (!record) {
    const ready = lightboxCanvas(product, width, height, market).then((canvas) => {
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.generateMipmaps = false
      texture.minFilter = THREE.LinearFilter
      return texture
    })
    record = { refs: 0, ready }
    pool.set(key, record)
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
        if (pool.get(key) === held) pool.delete(key)
        void held.ready.then(
          (t) => t.dispose(),
          () => undefined,
        )
      }
    },
  }
}
