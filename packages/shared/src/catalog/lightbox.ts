import { z } from 'zod'
import type { Market } from '../enums.ts'

export const LIGHTBOX_PRODUCTS = ['luna', 'ap3', 'x6', 'ag', 'go-ultra'] as const
export const LightboxProductSchema = z.enum(LIGHTBOX_PRODUCTS)
export type LightboxProduct = z.infer<typeof LightboxProductSchema>
export const LIGHTBOX_LABELS: Record<LightboxProduct, string> = {
  luna: 'Luna Ultra',
  ap3: 'Ace Pro 3',
  x6: 'X6',
  ag: '影翎 ANTIGRAVITY A1',
  'go-ultra': 'GO Ultra',
}
/** 方形也属于横版；仅由实际画面宽高判断，避免保存互相矛盾的方向。 */
export const lightboxOrientation = (width: number, height: number) =>
  width >= height ? 'landscape' : 'portrait'

/** Overseas artwork uses English product names; the workbench controls keep their UI language. */
export const lightboxProductLabel = (product: LightboxProduct, market: Market) =>
  market === 'overseas' && product === 'ag' ? 'ANTIGRAVITY A1' : LIGHTBOX_LABELS[product]
