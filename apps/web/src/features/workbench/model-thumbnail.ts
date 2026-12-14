import type { Asset, Market } from '@store/shared'
import { thumbnailSources } from './model-thumbnail-data.ts'
const thumbnails = import.meta.glob<string>('./model-thumbnails/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})
/** Static picker derivatives never override an updated catalog picture. */
export function modelThumbnail(asset: Asset, market: Market): string | undefined {
  const key = Object.hasOwn(thumbnailSources, `${asset.id}-${market}`)
    ? `${asset.id}-${market}`
    : asset.id
  if (!Object.hasOwn(thumbnailSources, key)) return undefined
  const hash = thumbnailSources[key]
  const picture = asset.productImage ?? asset.preview
  if (hash && picture && hash !== picture.sha256) return undefined
  return thumbnails[`./model-thumbnails/${key}.webp`]
}
