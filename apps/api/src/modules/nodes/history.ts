import { isDeepStrictEqual } from 'node:util'
import { and, asc, desc, eq, isNull, lte, sql } from 'drizzle-orm'
import { schema } from '@store/database'
import type { Database } from '@store/database'
import type { NodeEditSnapshot } from '@store/database/schema'
import { NODE_EDIT_HISTORY_LIMIT } from '@store/shared'
import type { Layout, NodeEditHistoryKind } from '@store/shared'
import type { RequestContext } from '../../context/actor.ts'
import { authorize } from '../../context/policy.ts'
import { effectiveSpace, findNode } from './repository.ts'
import type { NodeRow } from './repository.ts'

const { nodeCameras, nodeEditHistory, projectDrafts } = schema

export async function snapshotNode(db: Database, node: NodeRow): Promise<NodeEditSnapshot> {
  const [working] = await db
    .select({ layout: projectDrafts.layout })
    .from(projectDrafts)
    .where(eq(projectDrafts.baseNodeId, node.id))
  const cameras = await db
    .select({ id: nodeCameras.id, camera: nodeCameras.camera })
    .from(nodeCameras)
    .where(and(eq(nodeCameras.nodeId, node.id), isNull(nodeCameras.deletedAt)))
    .orderBy(asc(nodeCameras.sort))
  return {
    name: node.name,
    space: await effectiveSpace(db, node),
    layout: node.layout,
    workingLayout: working?.layout ?? null,
    cameras,
  }
}

/** Call within the project write transaction, before changing the node. */
export async function recordNodeEdit(
  db: Database,
  node: NodeRow,
  kind: NodeEditHistoryKind,
  intermediateLayouts: Layout[] = [],
  previousWorkingLayout?: Layout | null,
) {
  const snapshot = await snapshotNode(db, node)
  if (previousWorkingLayout !== undefined) snapshot.workingLayout = previousWorkingLayout
  await db.insert(nodeEditHistory).values([
    { nodeId: node.id, kind, snapshot },
    ...intermediateLayouts.map((workingLayout) => ({
      nodeId: node.id,
      kind,
      snapshot: { ...snapshot, workingLayout },
    })),
  ])
  const [oldestExtra] = await db
    .select({ seq: nodeEditHistory.seq })
    .from(nodeEditHistory)
    .where(eq(nodeEditHistory.nodeId, node.id))
    .orderBy(desc(nodeEditHistory.seq))
    .offset(NODE_EDIT_HISTORY_LIMIT)
    .limit(1)
  if (oldestExtra) {
    await db
      .delete(nodeEditHistory)
      .where(and(eq(nodeEditHistory.nodeId, node.id), lte(nodeEditHistory.seq, oldestExtra.seq)))
  }
}

export async function restoreNodeCameras(
  db: Database,
  nodeId: string,
  cameras: NodeEditSnapshot['cameras'],
  spaceChanged: boolean,
) {
  const savedCameras = new Map(cameras.map((entry) => [entry.id, entry.camera]))
  const rows = await db.select().from(nodeCameras).where(eq(nodeCameras.nodeId, nodeId))
  for (const row of rows) {
    const saved = savedCameras.get(row.id)
    if (!saved) {
      if (!row.deletedAt) {
        await db
          .update(nodeCameras)
          .set({ deletedAt: sql`now()` })
          .where(eq(nodeCameras.id, row.id))
      }
      continue
    }
    const { backgroundRevision: _revision, ...currentPose } = row.camera
    const { backgroundRevision: _savedRevision, ...savedPose } = saved
    if (row.deletedAt || spaceChanged || !isDeepStrictEqual(savedPose, currentPose)) {
      await db
        .update(nodeCameras)
        .set({
          deletedAt: null,
          camera: { ...saved, backgroundRevision: (row.camera.backgroundRevision ?? 0) + 1 },
        })
        .where(eq(nodeCameras.id, row.id))
    }
  }
}

export async function listNodeEdits(db: Database, ctx: RequestContext, nodeId: string) {
  const node = await findNode(db, nodeId)
  authorize(ctx.actor, 'node:read', { projectId: node.projectId })
  const rows = await db
    .select({
      id: nodeEditHistory.id,
      kind: nodeEditHistory.kind,
      savedAt: nodeEditHistory.createdAt,
    })
    .from(nodeEditHistory)
    .where(eq(nodeEditHistory.nodeId, nodeId))
    .orderBy(desc(nodeEditHistory.seq))
    .limit(NODE_EDIT_HISTORY_LIMIT)
  return { entries: rows.map((row) => ({ ...row, savedAt: row.savedAt.toISOString() })) }
}
