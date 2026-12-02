import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import type { Database } from '@store/database'
import { MAX_ARTWORK_FILE_BYTES, MAX_ARTWORK_SIDE, type ModelArtwork } from '@store/shared'
import type { RequestContext } from '../../context/actor.ts'
import { authorize } from '../../context/policy.ts'
import { AppError } from '../../lib/app-error.ts'
import type { StorageRoots } from '../../lib/storage.ts'
import { registerStoredFile } from '../../lib/stored-files.ts'
import { requireActiveProject } from '../nodes/repository.ts'

export async function uploadModelArtwork(
  db: Database,
  ctx: RequestContext,
  roots: StorageRoots,
  projectId: string,
  name: string,
  input: Buffer,
): Promise<ModelArtwork> {
  authorize(ctx.actor, 'project:update', { projectId })
  await requireActiveProject(db, projectId)
  if (!input.length || input.length > MAX_ARTWORK_FILE_BYTES)
    throw new AppError('VALIDATION_FAILED', '图片需小于16 MiB')
  let data: Buffer, width: number, height: number
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000 })
    const meta = await image.metadata()
    if (!['png', 'jpeg', 'webp'].includes(meta.format ?? '') || (meta.pages ?? 1) !== 1)
      throw new Error('format')
    const result = await image
      .rotate()
      .resize({
        width: MAX_ARTWORK_SIDE,
        height: MAX_ARTWORK_SIDE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' })
      .webp({ quality: 90 })
      .toBuffer({ resolveWithObject: true })
    data = result.data
    width = result.info.width
    height = result.info.height
  } catch {
    throw new AppError(
      'VALIDATION_FAILED',
      '请选用可读取的PNG、JPG或WebP图片；PDF请在上传区选择以转换第1页',
    )
  }
  const sha256 = createHash('sha256').update(data).digest('hex')
  const storageKey = `model-artwork/${projectId}/${sha256}.webp`
  const file = path.join(roots.storage, storageKey)
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, data, { flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
  const fileId = await registerStoredFile(db, {
    storageKey,
    kind: 'model-artwork',
    contentType: 'image/webp',
    bytes: data.length,
    sha256,
    originalName: name,
  })
  return { fileId, width, height, name, fit: 'contain' }
}
