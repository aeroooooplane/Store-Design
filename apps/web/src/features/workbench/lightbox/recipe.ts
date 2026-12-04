import type { LightboxProduct, Market } from '@store/shared'
export type Box = [number, number, number, number]
export interface Layer {
  role: string
  box: Box
  cover?: boolean
  focus?: [number, number]
  zoom?: number
}
/** Coordinates use the actual picture dimensions; no text is retyped or stretched. */
export function lightboxRecipe(
  product: LightboxProduct,
  W: number,
  H: number,
  market: Market = 'domestic',
): Layer[] {
  const land = W >= H,
    wide = W / H > 1.4
  let hero: Box, brand: Box
  if (land) {
    const fractions = {
      luna: wide ? 0.655 : 0.6,
      x6: wide ? 0.616 : 0.62,
      ap3: wide ? 0.535 : 0.58,
      ag: wide ? 0.525 : 0.65,
      'go-ultra': wide ? 0.614 : 0.6,
    }
    const fraction = fractions[product]
    hero = product === 'luna' ? [0, 0, W * fraction, H] : [W * (1 - fraction), 0, W * fraction, H]
    brand =
      product === 'luna' ? [W * fraction, 0, W * (1 - fraction), H] : [0, 0, W * (1 - fraction), H]
  } else {
    const fraction = product === 'luna' ? 0.56 : 0.55
    hero = [0, product === 'luna' ? 0 : H * (1 - fraction), W, H * fraction]
    brand = [0, product === 'luna' ? H * fraction : 0, W, H * (1 - fraction)]
  }
  const focuses: Record<LightboxProduct, [number, number]> = {
    luna: [0.62, 0.22],
    x6: [0.45, 0.4],
    ap3: [0.56, 0.4],
    ag: [0.48, 0.4],
    'go-ultra': [0.33, 0.4],
  }
  const layers: Layer[] = [
    {
      role: 'hero',
      box: hero,
      cover: true,
      focus: focuses[product],
      ...(product === 'luna' && market === 'domestic' ? { zoom: 1.16 } : {}),
    },
  ]
  const [bx, by, bw, bh] = brand
  const part = (role: string, x: number, y: number, w: number, h: number) =>
    layers.push({ role, box: [bx + x * bw, by + y * bh, w * bw, h * bh] })
  if (product === 'luna' && market === 'overseas') {
    part('logo', 0.05, 0.07, 0.9, 0.13)
    part('slogan', 0.055, 0.23, 0.89, 0.21)
    part('product', 0.07, 0.46, 0.86, 0.5)
  } else if (product === 'luna') {
    if (land) {
      part('logo', 0.05, 0.07, 0.9, 0.12)
      part('slogan', 0.075, 0.22, 0.85, 0.27)
    } else {
      part('logoPortrait', 0.07, 0.045, 0.86, 0.15)
      part('sloganPortrait', 0.045, 0.22, 0.91, 0.15)
    }
    // The two native transparent product cutouts retain the approved overlap.
    const pair: Box = [
      bx + (land ? 0.05 : 0.1) * bw,
      by + (land ? 0.49 : 0.41) * bh,
      (land ? 0.9 : 0.8) * bw,
      (land ? 0.48 : 0.55) * bh,
    ]
    const s = Math.min(pair[2] / 421, pair[3] / 520),
      x = pair[0] + (pair[2] - 421 * s) / 2,
      y = pair[1] + (pair[3] - 520 * s) / 2
    layers.push(
      { role: 'black', box: [x + 165 * s, y, 256 * s, 520 * s] },
      { role: 'white', box: [x, y + 120 * s, 184 * s, 400 * s] },
    )
    const [ix, iy, iw, ih] = hero,
      sw = Math.min(iw * 0.31, ih * 0.2)
    layers.push({
      role: 'signature',
      box: [
        ix + iw * (land ? 0.07 : 0.62),
        iy + ih * (wide && land ? 0.4 : 0.73),
        sw,
        (sw * 1122) / 1852,
      ],
    })
  } else if (product === 'ag') {
    part('logo', 0.05, 0.08, 0.9, 0.11)
    part('product', 0.055, 0.235, 0.89, land ? 0.48 : 0.49)
    part('slogan', 0.05, 0.765, 0.9, market === 'overseas' ? 0.14 : 0.09)
    part('legal', 0.05, 0.935, 0.9, 0.035)
  } else if (product === 'go-ultra') {
    part('logo', 0.07, 0.075, 0.86, land ? 0.12 : 0.14)
    part('slogan', 0.06, land ? 0.245 : 0.22, 0.88, 0.27)
    part('product', 0.07, land ? 0.54 : 0.51, 0.86, land ? 0.4 : 0.45)
  } else if (product === 'ap3' && market === 'overseas') {
    part('logo', 0.05, 0.12, 0.9, 0.2)
    part('product', 0.035, 0.38, 0.93, 0.55)
  } else if (product === 'ap3') {
    part('logo', 0.05, 0.075, 0.9, 0.13)
    part('slogan', 0.05, 0.235, 0.9, land ? 0.18 : 0.2)
    part('product', 0.035, land ? 0.45 : 0.445, 0.93, land ? 0.42 : 0.47)
    part('legal', 0.04, 0.935, 0.92, 0.034)
  } else {
    part('logo', 0.05, land ? 0.1 : 0.065, 0.9, 0.13)
    part('slogan', 0.045, land ? 0.275 : 0.245, 0.91, 0.15)
    part('product', 0.045, land ? 0.47 : 0.425, 0.91, land ? 0.46 : 0.52)
  }
  return layers
}

export const LIGHTBOX_CANVAS_SIDE = 1024
export function lightboxPixels(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    throw new Error('灯箱尺寸无效')
  const scale = LIGHTBOX_CANVAS_SIDE / Math.max(width, height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** Preserve physical orientation even when near-square sizes round to equal texture pixels. */
export function lightboxKey(
  product: LightboxProduct,
  width: number,
  height: number,
  market: Market = 'domestic',
) {
  const pixels = lightboxPixels(width, height)
  const direction = width < height ? 'portrait' : width / height > 1.4 ? 'wide' : 'square'
  return `${market}:${product}:${pixels.width}:${pixels.height}:${direction}`
}
