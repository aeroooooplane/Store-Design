import type { LightboxProduct, Market } from '@store/shared'
import { assetUrls } from './assets.ts'
import { overseasAssetUrls } from './overseas-assets.ts'
import { lightboxKey, lightboxPixels, lightboxRecipe } from './recipe.ts'

const images = new Map<string, Promise<HTMLImageElement>>()
const canvases = new Map<string, Promise<HTMLCanvasElement>>()
function load(url: string) {
  let entry = images.get(url)
  if (!entry) {
    entry = (async () => {
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    })()
    images.set(url, entry)
    void entry.catch(() => {
      if (images.get(url) === entry) images.delete(url)
    })
  }
  return entry
}
/** At most eight composed pixel buffers. Moving props reuses this picture without recomposing. */
export function lightboxCanvas(
  product: LightboxProduct,
  width: number,
  height: number,
  market: Market = 'domestic',
) {
  const pixels = lightboxPixels(width, height),
    key = lightboxKey(product, width, height, market)
  let result = canvases.get(key)
  if (result) {
    canvases.delete(key)
    canvases.set(key, result)
    return result
  }
  result = (async () => {
    const layers = lightboxRecipe(product, width, height, market).map((layer) => ({
      ...layer,
      box: [
        (layer.box[0] * pixels.width) / width,
        (layer.box[1] * pixels.height) / height,
        (layer.box[2] * pixels.width) / width,
        (layer.box[3] * pixels.height) / height,
      ] as [number, number, number, number],
    }))
    const roles = [...new Set(layers.map((l) => l.role))]
    const ready = new Map(
      await Promise.all(
        roles.map(async (role) => {
          const url = (market === 'overseas' ? overseasAssetUrls : assetUrls)[product][role]
          if (!url) throw new Error('灯箱素材缺失')
          return [role, await load(url)] as const
        }),
      ),
    )
    const canvas = document.createElement('canvas')
    canvas.width = pixels.width
    canvas.height = pixels.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法生成灯箱画面')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    for (const layer of layers) {
      const image = ready.get(layer.role)!
      const [x, y, w, h] = layer.box
      const scale =
        (layer.cover
          ? Math.max(w / image.naturalWidth, h / image.naturalHeight)
          : Math.min(w / image.naturalWidth, h / image.naturalHeight)) * (layer.zoom ?? 1)
      const dw = image.naturalWidth * scale,
        dh = image.naturalHeight * scale
      const [fx, fy] = layer.cover ? (layer.focus ?? [0.5, 0.5]) : [0.5, 0.5]
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, y, w, h)
      ctx.clip()
      ctx.drawImage(image, x + (w - dw) * fx, y + (h - dh) * fy, dw, dh)
      ctx.restore()
    }
    return canvas
  })()
  canvases.set(key, result)
  while (canvases.size > 8) canvases.delete(canvases.keys().next().value!)
  void result.catch(() => {
    if (canvases.get(key) === result) canvases.delete(key)
  })
  return result
}
