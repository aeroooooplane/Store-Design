import { asc, eq } from 'drizzle-orm'
import { schema, type Database } from '@store/database'
import type { ProjectRow } from './repository.ts'

const { projects, designNodes, projectDrafts, nodeCameras, nodeDisplays } = schema

/** 复制可编辑设计。渲染产物、交付记录和原项目的撤销历史不属于新项目。 */
export async function copyDesign(tx: Database, source: ProjectRow) {
  const { name, shopType, storeType, market, siStyle } = source
  const [copy] = await tx
    .insert(projects)
    .values({ name, shopType, storeType, market, siStyle, isHistorical: true })
    .returning()
  if (!copy) throw Error('历史项目创建失败')
  const nodes = await tx
    .select()
    .from(designNodes)
    .where(eq(designNodes.projectId, source.id))
    .orderBy(asc(designNodes.seq))
  const ids = new Map(nodes.map((n) => [n.id, crypto.randomUUID()]))
  function mapped(id: string) {
    const target = ids.get(id)
    if (!target) throw Error('项目节点关联不完整')
    return target
  }
  for (const n of nodes) {
    const nodeId = mapped(n.id)
    await tx.insert(designNodes).values({
      id: nodeId,
      projectId: copy.id,
      parentId: n.parentId ? mapped(n.parentId) : null,
      kind: n.kind,
      name: n.name,
      space: n.space,
      layout: n.layout,
      strategy: n.strategy,
      siStyle: n.siStyle,
      origin: n.origin,
      originRef:
        n.origin === 'recognition' ? null : n.originRef ? (ids.get(n.originRef) ?? null) : null,
      importedFrom: n.importedFrom,
      hiddenAt: n.hiddenAt,
    })
  }
  const drafts = await tx.select().from(projectDrafts).where(eq(projectDrafts.projectId, source.id))
  if (drafts.length)
    await tx.insert(projectDrafts).values(
      drafts.map((d) => ({
        projectId: copy.id,
        baseNodeId: mapped(d.baseNodeId),
        layout: d.layout,
      })),
    )
  const cameras = await tx
    .select({ row: nodeCameras })
    .from(nodeCameras)
    .innerJoin(designNodes, eq(nodeCameras.nodeId, designNodes.id))
    .where(eq(designNodes.projectId, source.id))
  if (cameras.length)
    await tx.insert(nodeCameras).values(
      cameras.map(({ row }) => ({
        nodeId: mapped(row.nodeId),
        sort: row.sort,
        camera: row.camera,
        deletedAt: row.deletedAt,
      })),
    )
  const displays = await tx
    .select({ row: nodeDisplays })
    .from(nodeDisplays)
    .innerJoin(designNodes, eq(nodeDisplays.nodeId, designNodes.id))
    .where(eq(designNodes.projectId, source.id))
  if (displays.length)
    await tx.insert(nodeDisplays).values(
      displays.map(({ row }) => ({
        nodeId: mapped(row.nodeId),
        edits: row.edits,
        updatedAt: row.updatedAt,
      })),
    )
  return copy
}
