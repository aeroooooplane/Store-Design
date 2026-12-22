import { eq } from 'drizzle-orm'
import { schema } from '@store/database'
import type { Database } from '@store/database'
import { MAX_NODES_PER_PROJECT } from '@store/shared'
import type { Space } from '@store/shared'
import { AppError, notFound } from '../../lib/app-error.ts'

/**
 * Plain lookups of history nodes and their project, shared by the modules that work on nodes
 * (nodes, cameras, renders). They import nothing from those modules, so none of them import
 * each other just for this.
 */
const { designNodes, projects } = schema
export type NodeRow = typeof designNodes.$inferSelect

export async function findNode(db: Database, nodeId: string): Promise<NodeRow> {
  const [row] = await db.select().from(designNodes).where(eq(designNodes.id, nodeId))
  if (!row) throw notFound('节点')
  return row
}

/** A saved node can use its own space or inherit the nearest saved space. */
export async function effectiveSpace(db: Database, node: NodeRow): Promise<Space | null> {
  let row = node
  for (let depth = 0; depth <= MAX_NODES_PER_PROJECT; depth++) {
    if (row.space || !row.parentId) return row.space
    row = await findNode(db, row.parentId)
  }
  return null
}

/** Projects in the recycle bin are read-only. */
export async function requireActiveProject(db: Database, projectId: string, lock = false) {
  const lookup = db
    .select({
      deletedAt: projects.deletedAt,
      siStyle: projects.siStyle,
      shopType: projects.shopType,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
  const [project] = await (lock ? lookup.for('update') : lookup)
  if (!project) throw notFound('项目')
  if (project.deletedAt) throw new AppError('INVALID_STATE', '项目在回收站中，请先恢复')
  return project
}
