import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { similarCaseIndexId } from '@store/shared'
import { contentTypeFor } from '../../lib/storage.ts'
import type { StorageRoots } from '../../lib/storage.ts'

const asset = z.object({
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  suffix: z.enum(['png', 'jpg', 'json']),
})
const publication = z.object({ assets: z.record(z.uuid(), asset) })

/** Installed outside Git. Listing a file here grants access through the existing file policy. */
export async function findPublishedCaseFile(roots: StorageRoots, id: string) {
  const manifest = await readFile(
    path.join(roots.storage, 'similar-cases', 'published.json'),
    'utf8',
  )
    .then((raw) => publication.safeParse(JSON.parse(raw)))
    .catch(() => null)
  if (!manifest?.success) return null
  const file = manifest.data.assets[id]
  if (!file || (file.suffix === 'json') !== (id === similarCaseIndexId)) return null
  const storageKey = 'similar-cases/' + file.sha256 + '.' + file.suffix
  return {
    root: 'storage' as const,
    storageKey,
    sha256: file.sha256,
    contentType: contentTypeFor(storageKey),
    originalName: null,
  }
}
