import { isDeepStrictEqual } from 'node:util'
import { and, eq, desc } from 'drizzle-orm'
import { z } from 'zod'
import { schema } from '@store/database'
import type { Database } from '@store/database'
import { LayoutSchema } from '@store/shared'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { AppError, notFound } from '../../lib/app-error.ts'
import { authorize } from '../../context/policy.ts'
import { recordAudit } from '../audit/record.ts'

const params = z.object({ projectId: z.uuid(), nodeId: z.uuid() })
const placement = z.object({
  uploadId: z.uuid(),
  x: z.number().finite(),
  z: z.number().finite(),
  width: z.number().positive().max(5000),
})
const body = z.object({
  previous: z.uuid().nullable(),
  action: z.enum(['align', 'confirm', 'revise']),
  note: z.string().trim().max(1000),
  paper: placement.nullable(),
  layout: LayoutSchema,
})
const { projects, designNodes, projectDrafts, auditEvents, planUploads } = schema
const entity = 'history-review'
function events(db: Database, id: string) {
  return db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      createdAt: auditEvents.createdAt,
      detail: auditEvents.detail,
    })
    .from(auditEvents)
    .where(and(eq(auditEvents.entity, entity), eq(auditEvents.entityId, id)))
    .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
}
export const reviewRoutes: FastifyPluginAsyncZod<{ db: Database }> = async (app, { db }) => {
  const path = '/projects/:projectId/nodes/:nodeId/reviews'
  app.get(path, { schema: { params } }, async ({ params: p, ctx }) => {
    authorize(ctx.actor, 'project:read', { projectId: p.projectId })
    const [project] = await db.select().from(projects).where(eq(projects.id, p.projectId))
    if (!project?.isHistorical || project.deletedAt) throw notFound('历史项目')
    const [node] = await db
      .select()
      .from(designNodes)
      .where(and(eq(designNodes.projectId, p.projectId), eq(designNodes.id, p.nodeId)))
    if (!node?.layout || node.hiddenAt) throw notFound('方案')
    const uploads = await db
      .select({
        id: planUploads.id,
        fileId: planUploads.fileId,
        page: planUploads.page,
        width: planUploads.width,
        height: planUploads.height,
      })
      .from(planUploads)
      .where(eq(planUploads.projectId, p.projectId))
      .orderBy(desc(planUploads.createdAt))
    return { uploads, records: await events(db, node.id) }
  })
  app.post(path, { schema: { params, body } }, async ({ params: p, ctx, body: b }) => {
    authorize(ctx.actor, 'project:update', { projectId: p.projectId })
    return db.transaction(async (tx) => {
      const [project] = await tx
        .select()
        .from(projects)
        .where(eq(projects.id, p.projectId))
        .for('update')
      if (!project?.isHistorical || project.deletedAt) throw notFound('历史项目')
      const [node] = await tx
        .select()
        .from(designNodes)
        .where(and(eq(designNodes.projectId, p.projectId), eq(designNodes.id, p.nodeId)))
        .for('update')
      if (!node?.layout || node.hiddenAt) throw notFound('方案')
      if (b.paper) {
        const [u] = await tx
          .select()
          .from(planUploads)
          .where(and(eq(planUploads.id, b.paper.uploadId), eq(planUploads.projectId, p.projectId)))
        if (!u) throw notFound('本项目原图')
      } else if (b.action === 'align') throw notFound('原图')
      const [draft] = await tx
        .select()
        .from(projectDrafts)
        .where(and(eq(projectDrafts.projectId, p.projectId), eq(projectDrafts.baseNodeId, node.id)))
        .for('update')
      const [last] = await events(tx, node.id).limit(1)
      if (
        (last?.id ?? null) !== b.previous ||
        !isDeepStrictEqual(LayoutSchema.parse(draft?.layout ?? node.layout), b.layout)
      )
        throw new AppError('REVISION_CONFLICT', '审核或草稿已变更，请刷新后再核对')
      await recordAudit(tx, ctx, {
        entity,
        entityId: node.id,
        action: b.action,
        detail: {
          projectId: p.projectId,
          note: b.note,
          paper: b.paper,
          layout: b.layout,
          previous: b.previous,
        },
      })
      return { saved: true }
    })
  })
}
