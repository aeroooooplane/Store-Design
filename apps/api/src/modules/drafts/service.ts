import { isDeepStrictEqual } from 'node:util'
import { and, desc, eq, sql } from 'drizzle-orm'
import { schema } from '@store/database'
import type { Database } from '@store/database'
import { resolveFacadeMounts } from '@store/shared'
import type { Draft, DraftPut, DraftSaved } from '@store/shared'
import type { RequestContext } from '../../context/actor.ts'
import { authorize } from '../../context/policy.ts'
import { AppError, notFound } from '../../lib/app-error.ts'
import { recordNodeEdit } from '../nodes/history.ts'
import { checkLayout, requireActiveProject, resolveSpace } from '../nodes/service.ts'

const { designNodes, projectDrafts } = schema
type DraftRow = typeof projectDrafts.$inferSelect

/** A draft continues an existing design step; render nodes are outputs, not edit bases. */
const DRAFT_BASE_KINDS = new Set(['space', 'plan', 'edit', 'white'])

function toDraft(row: DraftRow): Draft {
  return {
    projectId: row.projectId,
    baseNodeId: row.baseNodeId,
    layout: row.layout,
    revision: row.revision,
    updatedAt: row.updatedAt.toISOString(),
  }
}

async function projectedDraft(db: Database, row: DraftRow): Promise<Draft> {
  const draft = toDraft(row)
  if (!draft.layout.items.some((item) => item.facadeMount)) return draft
  return {
    ...draft,
    layout: resolveFacadeMounts(draft.layout, await resolveSpace(db, row.baseNodeId)),
  }
}

const draftKey = (projectId: string, baseNodeId: string) =>
  and(eq(projectDrafts.projectId, projectId), eq(projectDrafts.baseNodeId, baseNodeId))

export async function draftRows(db: Database, projectId: string) {
  return db
    .select()
    .from(projectDrafts)
    .where(eq(projectDrafts.projectId, projectId))
    .orderBy(desc(projectDrafts.updatedAt), projectDrafts.baseNodeId)
}

export async function currentDraft(db: Database, projectId: string, baseNodeId: string) {
  const [row] = await db.select().from(projectDrafts).where(draftKey(projectId, baseNodeId))
  return row
}

export async function listDrafts(db: Database, ctx: RequestContext, projectId: string) {
  authorize(ctx.actor, 'draft:read', { projectId })
  return Promise.all((await draftRows(db, projectId)).map((row) => projectedDraft(db, row)))
}

function conflict(row: DraftRow | undefined): AppError {
  return row
    ? new AppError('REVISION_CONFLICT', '草稿已被其他窗口修改，请刷新后再保存', {
        currentRevision: row.revision,
      })
    : new AppError('REVISION_CONFLICT', '草稿已不存在，请刷新后再保存', { currentRevision: null })
}

export async function getDraft(
  db: Database,
  ctx: RequestContext,
  projectId: string,
): Promise<Draft> {
  authorize(ctx.actor, 'draft:read', { projectId })
  const [row] = await draftRows(db, projectId)
  if (!row) throw notFound('草稿')
  return projectedDraft(db, row)
}

/**
 * Saves the working layout of one history node. The first save needs no revision; later saves must name the
 * revision they started from, so a stale window cannot overwrite newer work.
 */
export async function saveDraft(
  db: Database,
  ctx: RequestContext,
  projectId: string,
  expectedRevision: number | null,
  input: DraftPut,
): Promise<DraftSaved> {
  authorize(ctx.actor, 'draft:write', { projectId })
  return db.transaction(async (tx) => {
    await requireActiveProject(tx, projectId, true)
    const [base] = await tx.select().from(designNodes).where(eq(designNodes.id, input.baseNodeId))
    if (!base || base.projectId !== projectId) throw notFound('草稿所基于的节点')
    if (!DRAFT_BASE_KINDS.has(base.kind))
      throw new AppError('INVALID_STATE', '渲染节点不能作为编辑起点')
    const space = await resolveSpace(tx, base.id)
    const layout = resolveFacadeMounts(input.layout, space)
    const issues = await checkLayout(tx, space, layout, 'draft')

    const { baseNodeId } = input
    const prior = await currentDraft(tx, projectId, baseNodeId)
    let row: DraftRow | undefined
    if (expectedRevision === null) {
      ;[row] = await tx
        .insert(projectDrafts)
        .values({ projectId, baseNodeId, layout })
        .onConflictDoNothing({ target: [projectDrafts.projectId, projectDrafts.baseNodeId] })
        .returning()
      if (!row) {
        const existing = prior
        throw new AppError('REVISION_REQUIRED', '已有草稿，请带上 If-Match 版本号保存', {
          currentRevision: existing?.revision ?? null,
        })
      }
    } else {
      ;[row] = await tx
        .update(projectDrafts)
        .set({ layout, revision: sql`${projectDrafts.revision} + 1`, updatedAt: sql`now()` })
        .where(and(draftKey(projectId, baseNodeId), eq(projectDrafts.revision, expectedRevision)))
        .returning()
      if (!row) throw conflict(prior)
    }
    const before = prior?.layout ?? base.layout
    let previous = before && resolveFacadeMounts(before, space)
    const intermediate = []
    for (const checkpoint of input.intermediateLayouts ?? []) {
      const projected = resolveFacadeMounts(checkpoint, space)
      if (isDeepStrictEqual(previous, projected)) continue
      await checkLayout(tx, space, projected, 'draft')
      intermediate.push(projected)
      previous = projected
    }
    if (intermediate.length || !isDeepStrictEqual(previous, layout)) {
      await recordNodeEdit(tx, base, 'layout', intermediate, prior?.layout ?? null)
    }
    return { draft: toDraft(row), issues }
  })
}

export async function discardDraft(
  db: Database,
  ctx: RequestContext,
  projectId: string,
  expectedRevision: number,
  requestedNodeId?: string,
): Promise<void> {
  authorize(ctx.actor, 'draft:write', { projectId })
  await requireActiveProject(db, projectId)
  // The older endpoint allowed deletion without a base ID when there was a single draft.
  let baseNodeId = requestedNodeId
  if (!baseNodeId) {
    const rows = await draftRows(db, projectId)
    if (rows.length > 1) throw new AppError('REVISION_CONFLICT', '请指定要丢弃草稿的节点')
    baseNodeId = rows[0]?.baseNodeId
    if (!baseNodeId) throw conflict(undefined)
  }
  const deleted = await db
    .delete(projectDrafts)
    .where(and(draftKey(projectId, baseNodeId), eq(projectDrafts.revision, expectedRevision)))
    .returning({ projectId: projectDrafts.projectId })
  if (!deleted.length) throw conflict(await currentDraft(db, projectId, baseNodeId))
}
