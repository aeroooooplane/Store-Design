import { createReadStream } from 'node:fs'
import { eq } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { schema, type Database } from '@store/database'
import { ApiErrorSchema, MAX_ARTWORK_FILE_BYTES, ModelArtworkSchema } from '@store/shared'
import { authorize } from '../../context/policy.ts'
import { AppError, notFound } from '../../lib/app-error.ts'
import { resolveStoredFile, type StorageRoots } from '../../lib/storage.ts'
import { uploadModelArtwork } from './service.ts'

export const modelArtworkRoutes: FastifyPluginAsyncZod<{
  db: Database
  roots: StorageRoots
}> = async (app, { db, roots }) => {
  app.addContentTypeParser(
    ['image/png', 'image/jpeg', 'image/webp'],
    { parseAs: 'buffer', bodyLimit: MAX_ARTWORK_FILE_BYTES },
    (_r, body, done) => done(null, body),
  )
  app.post(
    '/projects/:projectId/model-artwork',
    {
      bodyLimit: MAX_ARTWORK_FILE_BYTES,
      schema: {
        tags: ['model-artwork'],
        summary: '上传广告机、电子水牌或灯箱的自定义画面',
        params: z.object({ projectId: z.uuid() }),
        querystring: z.object({ name: z.string().trim().min(1).max(200).default('自定义画面') }),
        body: z.unknown(),
        response: {
          201: ModelArtworkSchema,
          400: ApiErrorSchema,
          403: ApiErrorSchema,
          404: ApiErrorSchema,
          409: ApiErrorSchema,
          413: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!Buffer.isBuffer(request.body)) throw new AppError('VALIDATION_FAILED', '请上传图片文件')
      return reply
        .code(201)
        .send(
          await uploadModelArtwork(
            db,
            request.ctx,
            roots,
            request.params.projectId,
            request.query.name,
            request.body,
          ),
        )
    },
  )
  app.get(
    '/model-artwork/:fileId',
    {
      schema: {
        tags: ['model-artwork'],
        summary: '读取已上传的道具画面',
        params: z.object({ fileId: z.uuid() }),
        response: { 200: z.unknown(), 304: z.unknown(), 403: ApiErrorSchema, 404: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const [file] = await db
        .select()
        .from(schema.storedFiles)
        .where(eq(schema.storedFiles.id, request.params.fileId))
      if (!file || file.kind !== 'model-artwork' || file.root !== 'storage')
        throw notFound('道具画面')
      const projectId = file.storageKey.split('/')[1]
      if (!projectId) throw notFound('道具画面')
      authorize(request.ctx.actor, 'file:read', { projectId })
      const resolved = await resolveStoredFile(roots, 'storage', file.storageKey)
      const etag = `"${file.sha256}"`
      reply.header('etag', etag).header('cache-control', 'private, max-age=31536000, immutable')
      if (request.headers['if-none-match'] === etag) return reply.code(304).send()
      return reply.type('image/webp').send(createReadStream(resolved.file))
    },
  )
}
