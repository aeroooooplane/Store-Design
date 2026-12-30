import { z } from 'zod'

export const MAX_ARTWORK_FILE_BYTES = 16 * 1024 * 1024
export const MAX_ARTWORK_SIDE = 1600

/** A private immutable upload, referenced by id so gateway URLs never enter saved layouts. */
export const ModelArtworkSchema = z.object({
  fileId: z.uuid(),
  width: z.int().positive().max(MAX_ARTWORK_SIDE),
  height: z.int().positive().max(MAX_ARTWORK_SIDE),
  name: z.string().trim().min(1).max(200),
  fit: z.enum(['contain', 'cover']).default('contain'),
})
export type ModelArtwork = z.infer<typeof ModelArtworkSchema>

export function supportsModelArtwork(item: {
  led?: unknown
  function: string
  name: string
  assetId?: string | null
}): boolean {
  return (
    (item.function === 'screen' && !!item.led) ||
    item.assetId === 'asset-90000003' ||
    (item.function === 'screen' && /广告机|电子水牌/.test(item.name)) ||
    (item.function === 'signage' && item.name.includes('灯箱'))
  )
}
