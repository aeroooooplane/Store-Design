import { createHash } from 'node:crypto'
import { asc, desc, eq } from 'drizzle-orm'
import { schema } from '@store/database'
import type { Database } from '@store/database'
import { nodeSiStyle } from '@store/shared'
import type {
  AgentAction,
  AgentContent,
  AgentMessage,
  AgentReply,
  AgentSend,
  AgentSession,
  AgentStreamEvent,
} from '@store/shared'
import { chatWithGateway } from '../../ai/chat.ts'
import { readGatewayAi } from '../../ai/company-gateway.ts'
import type { ChatMessage, ToolCall } from '../../ai/chat.ts'
import { readSettings } from '../../ai/settings.ts'
import type { AppConfig } from '../../config/env.ts'
import type { RequestContext } from '../../context/actor.ts'
import { authorize } from '../../context/policy.ts'
import { AppError, notFound } from '../../lib/app-error.ts'
import type { StorageRoots } from '../../lib/storage.ts'
import { setCameraDeleted } from '../cameras/service.ts'
import { fileUrl } from '../../lib/file-url.ts'
import { registerStoredFile, writeStorageFile } from '../../lib/stored-files.ts'
import { getNode, requireActiveProject, setHidden } from '../nodes/service.ts'
import { getProject } from '../projects/service.ts'
import { buildToolContext, findTool, refreshNode, stateSummary, toolSpecs } from './tools.ts'
import type { ToolContext } from './tools.ts'
import { answerSiRules } from './si-rules.ts'

const { agentActions, agentMessages, agentSessions } = schema
type SessionRow = typeof agentSessions.$inferSelect
type MessageRow = typeof agentMessages.$inferSelect
type ActionRow = typeof agentActions.$inferSelect

/** Tool rounds for one user message; past this the model is asked to wrap up. */
const MAX_ROUNDS = 8
/** Earlier turns replayed to the model (user and assistant text only). */
const HISTORY_TURNS = 20
const DEFAULT_TITLE = '新对话'
const MAX_SESSIONS = 100

const SYSTEM_PROMPT = `你是门店空间设计工作台的设计助理，帮设计师在当前项目里排布道具。
规则：
- 只能通过提供的工具查看和修改项目；不要凭空编造坐标、尺寸或模型编号。
- 所有长度单位为毫米；道具位置以中心点表示，x 向右、z 向下，旋转为 0–360 度的任意角度（斜墙上放置时程序自动与墙平行）。
- 用户要求修改异型平面或多面墙时，先看原空间和边表，一次算出完整外轮廓，用 edit_space 的 boundary_mm 一次保存；只移动多个原顶点时一次提交 move_vertices。不要逐墙、逐顶点反复保存。一次请求只建一个空间版本，保留原空间与方案。入口、开放边、柱子及门头应尽量沿用，位置不明时先询问。\n- 用户明确要求同时重新排布时，先保存新的空间版本，再从该空间生成方案。
- 空间的 edges 是边表：eN 为顶点 N 到 N+1 的边，依次是长度、走向（0° 为 +x，90° 为 +z）、所属墙（从入口看：back 后墙，front 入口一侧，left/right 左右墙；斜向为斜墙），以及入口、开放边。
- 放置道具优先使用 along/position 贴墙描述，让程序按真实的边计算坐标；需要精确位置时用 move_item 的相对偏移。放不下时工具会报错，按提示换位置或换墙。
- 修改后如果检查结果有问题，告诉用户问题是什么，并提出解决办法。
- 用简体中文简洁回答，说明做了什么、结果如何；不要输出 JSON。
- 用户没有明确要求修改时，只回答问题，不要改动布局。`

function toSession(row: SessionRow): AgentSession {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function toAction(row: ActionRow): AgentAction {
  return {
    id: row.id,
    messageId: row.messageId,
    toolName: row.toolName,
    input: row.input,
    result: row.result ?? null,
    status: row.status as AgentAction['status'],
    resultingNodeId: row.resultingNodeId,
    undoneAt: row.undoneAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}

function toMessage(row: MessageRow, actions: ActionRow[]): AgentMessage {
  return {
    id: row.id,
    sessionId: row.sessionId,
    role: row.role as AgentMessage['role'],
    content: row.content as AgentContent,
    imageUrl: row.imageFileId ? fileUrl(row.imageFileId) : null,
    model: row.model,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    costCny: row.costCny,
    createdAt: row.createdAt.toISOString(),
    actions: actions.map(toAction),
  }
}

async function findSession(db: Database, sessionId: string): Promise<SessionRow> {
  const [row] = await db.select().from(agentSessions).where(eq(agentSessions.id, sessionId))
  if (!row) throw notFound('对话')
  return row
}

export async function createSession(
  db: Database,
  ctx: RequestContext,
  projectId: string,
  input: { title?: string },
): Promise<AgentSession> {
  authorize(ctx.actor, 'agent:write', { projectId })
  await requireActiveProject(db, projectId)
  const [row] = await db
    .insert(agentSessions)
    .values({ projectId, title: input.title ?? DEFAULT_TITLE })
    .returning()
  if (!row) throw new Error('Session insert returned no row')
  return toSession(row)
}

export async function listSessions(
  db: Database,
  ctx: RequestContext,
  projectId: string,
): Promise<AgentSession[]> {
  authorize(ctx.actor, 'agent:read', { projectId })
  const rows = await db
    .select()
    .from(agentSessions)
    .where(eq(agentSessions.projectId, projectId))
    .orderBy(desc(agentSessions.updatedAt))
    .limit(MAX_SESSIONS)
  return rows.map(toSession)
}

async function messagesOf(db: Database, sessionId: string): Promise<AgentMessage[]> {
  const rows = await db
    .select()
    .from(agentMessages)
    .where(eq(agentMessages.sessionId, sessionId))
    .orderBy(asc(agentMessages.createdAt), asc(agentMessages.id))
  const actions = rows.length
    ? await db
        .select({ action: agentActions })
        .from(agentActions)
        .innerJoin(agentMessages, eq(agentMessages.id, agentActions.messageId))
        .where(eq(agentMessages.sessionId, sessionId))
        .orderBy(asc(agentActions.createdAt))
    : []
  return rows.map((row) =>
    toMessage(
      row,
      actions.filter((a) => a.action.messageId === row.id).map((a) => a.action),
    ),
  )
}

export async function listMessages(
  db: Database,
  ctx: RequestContext,
  sessionId: string,
): Promise<AgentMessage[]> {
  const session = await findSession(db, sessionId)
  authorize(ctx.actor, 'agent:read', { projectId: session.projectId })
  return messagesOf(db, sessionId)
}

/** The plan picture sent with a message, kept like an upload. */
async function storeImage(
  db: Database,
  roots: StorageRoots,
  projectId: string,
  base64: string,
): Promise<string> {
  const data = Buffer.from(base64, 'base64')
  if (data.length < 8 || data.readUInt32BE(0) !== 0x89504e47) {
    throw new AppError('VALIDATION_FAILED', '平面截图必须是 PNG')
  }
  const sha256 = createHash('sha256').update(data).digest('hex')
  const storageKey = `agent/${projectId}/${sha256.slice(0, 16)}.png`
  await writeStorageFile(roots, storageKey, data)
  return registerStoredFile(db, {
    storageKey,
    kind: 'agent_image',
    contentType: 'image/png',
    bytes: data.length,
    sha256,
    originalName: null,
  })
}

/** Earlier turns as the model sees them: just what was said, not the tool traffic. */
function replayHistory(messages: AgentMessage[]): ChatMessage[] {
  const spoken = messages.filter((m) => m.role !== 'tool' && m.content.text.trim())
  return spoken.slice(-HISTORY_TURNS).map((m) => ({
    role: m.role === 'user' ? 'user' : 'assistant',
    content: m.content.text,
  }))
}

async function insertMessage(
  db: Database,
  sessionId: string,
  role: AgentMessage['role'],
  content: AgentContent,
  extra: Partial<{
    imageFileId: string
    model: string
    tokensIn: number
    tokensOut: number
    costCny: number
  }> = {},
): Promise<{ id: string }> {
  const [row] = await db
    .insert(agentMessages)
    .values({ sessionId, role, content, ...extra })
    .returning({ id: agentMessages.id })
  if (!row) throw new Error('Message insert returned no row')
  return row
}

/** Runs one tool call, records it, and returns what the model is told. */
async function runTool(
  db: Database,
  tools: ToolContext,
  messageId: string,
  call: ToolCall,
  blocked?: string,
): Promise<{ content: string; nodeId?: string }> {
  const tool = findTool(call.name)
  let result: Record<string, unknown>
  let status: AgentAction['status'] = 'succeeded'
  let nodeId: string | undefined
  if (blocked) {
    result = { error: blocked }
    status = 'failed'
  } else if (!tool) {
    result = { error: `没有工具 ${call.name}` }
    status = 'failed'
  } else {
    const parsed = tool.schema.safeParse(call.arguments)
    if (!parsed.success) {
      result = { error: `参数不正确：${parsed.error.issues.map((i) => i.message).join('；')}` }
      status = 'failed'
    } else {
      try {
        const outcome = await tool.run(tools, parsed.data)
        result = outcome.result
        nodeId = outcome.nodeId
      } catch (error) {
        // Expected failures (a bad state, an unknown model) are the model's to work around.
        if (!(error instanceof AppError)) throw error
        result = { error: error.message }
        status = 'failed'
      }
    }
  }
  await db.insert(agentActions).values({
    messageId,
    toolName: call.name,
    input: call.arguments,
    result,
    status,
    resultingNodeId: nodeId ?? null,
  })
  if (nodeId) await refreshNode(tools, nodeId)
  return { content: JSON.stringify(result), ...(nodeId ? { nodeId } : {}) }
}

/**
 * One turn of the conversation: the user's message is kept, the model answers with tools
 * (each change becoming a node), and the final answer comes back with where the project
 * now stands. A failed model call still keeps the user's message.
 */
export async function sendMessage(
  db: Database,
  ctx: RequestContext,
  config: AppConfig,
  roots: StorageRoots,
  sessionId: string,
  input: AgentSend,
  onEvent?: (event: Extract<AgentStreamEvent, { type: 'user' | 'delta' }>) => void,
): Promise<AgentReply> {
  const session = await findSession(db, sessionId)
  authorize(ctx.actor, 'agent:write', { projectId: session.projectId })
  await requireActiveProject(db, session.projectId)
  const project = await getProject(db, ctx, session.projectId)
  const ai = await readGatewayAi(db, config.ai)
  const settings = readSettings(ai)
  if (!settings.agentModel) {
    throw new AppError('VALIDATION_FAILED', '还没有可用的 Agent 模型，请先在设置中配置模型密钥')
  }
  const rulesOnly =
    /\bsi\s*[12](?:\.0)?|建店|开店|报审|报批|验收|手册|设计规范|设计标准|建店规则/i.test(
      input.text,
    ) &&
    !/帮我改|修改|改成|改为|改一下|换成|切换|调整|移动|挪到|新建|新增|创建|生成|出一版|做成|移到|移除|删除|加一|放置|布置|排布/.test(
      input.text,
    )
  const rulesNode = rulesOnly && input.nodeId ? await getNode(db, ctx, input.nodeId) : null
  if (rulesNode && rulesNode.projectId !== project.id) throw notFound('节点')
  // A configured vision model can see the plan screenshot.
  const picture = rulesOnly ? undefined : input.planPng
  const tools = rulesOnly
    ? null
    : await buildToolContext(
        db,
        ctx,
        config,
        project,
        input.nodeId ?? null,
        input.selectedItemIds ?? [],
      )

  const history = await messagesOf(db, sessionId)
  const imageFileId =
    !rulesOnly && input.planPng ? await storeImage(db, roots, project.id, input.planPng) : undefined
  const userContent: AgentContent = {
    text: input.text,
    nodeId: input.nodeId ?? null,
    ...(input.selectedItemIds?.length ? { selectedItemIds: input.selectedItemIds } : {}),
  }
  const userMessage = await insertMessage(db, sessionId, 'user', userContent, {
    ...(imageFileId ? { imageFileId } : {}),
  })
  onEvent?.({ type: 'user', id: userMessage.id })
  if (session.title === DEFAULT_TITLE && history.length === 0) {
    await db
      .update(agentSessions)
      .set({ title: input.text.slice(0, 30) })
      .where(eq(agentSessions.id, sessionId))
  }

  let currentNodeId = tools?.node?.id ?? rulesNode?.id ?? null
  let replyId: string | null = null
  if (!tools) {
    const result = await answerSiRules(
      db,
      { ...config, ai },
      sessionId,
      input.text,
      rulesNode ? nodeSiStyle(rulesNode, project.siStyle) : project.siStyle,
      onEvent && ((text) => onEvent({ type: 'delta', round: 0, text })),
    )
    const assistant = await insertMessage(
      db,
      sessionId,
      'assistant',
      { text: result.text },
      {
        model: result.model,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        costCny: result.costCny,
      },
    )
    replyId = assistant.id
  } else {
    const conversation: ChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'system',
        content: `当前项目状态（JSON）：\n${JSON.stringify(stateSummary(tools))}`,
      },
      ...replayHistory(history),
      {
        role: 'user',
        content: picture ? `${input.text}\n（附上了当前平面截图）` : input.text,
        ...(picture ? { images: [{ mediaType: 'image/png' as const, base64: picture }] } : {}),
      },
    ]

    let spaceCreated = false
    for (let round = 0; ; round++) {
      const wrapUp = round >= MAX_ROUNDS
      const result = await chatWithGateway(db, ai, {
        purpose: 'agent',
        modelId: settings.agentModel,
        messages: wrapUp
          ? [
              ...conversation,
              { role: 'system', content: '工具调用次数已达上限，请直接总结目前的结果。' },
            ]
          : conversation,
        ...(wrapUp ? {} : { tools: toolSpecs }),
        ref: { type: 'agent_session', id: sessionId },
        ...(onEvent ? { onText: (text) => onEvent({ type: 'delta', round, text }) } : {}),
      })
      const toolCalls = wrapUp ? [] : result.toolCalls
      const assistant = await insertMessage(
        db,
        sessionId,
        'assistant',
        { text: result.text, ...(toolCalls.length ? { toolCalls } : {}) },
        {
          model: result.model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
          costCny: result.costCny,
        },
      )
      replyId = assistant.id
      if (!toolCalls.length) break
      conversation.push({
        role: 'assistant',
        content: result.text,
        toolCalls,
        ...(result.responseItems ? { responseItems: result.responseItems } : {}),
      })
      const multipleSpaceEdits = toolCalls.filter((call) => call.name === 'edit_space').length > 1
      for (const call of toolCalls) {
        const changesSpace = call.name === 'edit_space'
        const blocked = changesSpace
          ? spaceCreated
            ? '本轮已经保存了一个新空间。其余轮廓修改请在下一条指令中提出。'
            : multipleSpaceEdits
              ? '本轮多处轮廓修改必须合并为一次 edit_space，提交完整 boundary_mm 或 move_vertices。此批未保存任何空间。'
              : undefined
          : undefined
        const outcome = await runTool(db, tools, assistant.id, call, blocked)
        if (changesSpace && outcome.nodeId) spaceCreated = true
        if (outcome.nodeId) currentNodeId = outcome.nodeId
        await insertMessage(db, sessionId, 'tool', {
          text: outcome.content,
          toolCallId: call.id,
          toolName: call.name,
        })
        conversation.push({ role: 'tool', content: outcome.content, toolCallId: call.id })
      }
    }
  }

  await db
    .update(agentSessions)
    .set({ updatedAt: new Date() })
    .where(eq(agentSessions.id, sessionId))
  const all = await messagesOf(db, sessionId)
  const stored = all.find((m) => m.id === userMessage.id)
  const reply = all.find((m) => m.id === replyId)
  if (!stored || !reply) throw new Error('Conversation rows missing after insert')
  return { userMessage: stored, reply, currentNodeId }
}

/**
 * Undoes an action: hides the node(s) it made, deletes a view it added or restores one it
 * removed. A read-only or already undone action cannot be undone.
 *
 * One transaction: the action row is locked while the "already undone" check runs, and either
 * every node / view is reverted and the action marked undone, or nothing changes.
 */
export async function undoAction(
  db: Database,
  ctx: RequestContext,
  actionId: string,
): Promise<AgentAction> {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ action: agentActions, projectId: agentSessions.projectId })
      .from(agentActions)
      .innerJoin(agentMessages, eq(agentMessages.id, agentActions.messageId))
      .innerJoin(agentSessions, eq(agentSessions.id, agentMessages.sessionId))
      .where(eq(agentActions.id, actionId))
      .for('update', { of: agentActions })
    if (!found) throw notFound('操作')
    authorize(ctx.actor, 'agent:write', { projectId: found.projectId })
    const action = found.action
    if (action.undoneAt) throw new AppError('INVALID_STATE', '该操作已撤销')
    const listed = action.result?.nodeIds
    const nodeIds = Array.isArray(listed)
      ? listed.filter((id): id is string => typeof id === 'string')
      : action.resultingNodeId
        ? [action.resultingNodeId]
        : []
    const cameraId = typeof action.result?.cameraId === 'string' ? action.result.cameraId : null
    const restoreId =
      typeof action.result?.restoreCameraId === 'string' ? action.result.restoreCameraId : null
    if (nodeIds.length) {
      for (const nodeId of nodeIds) await setHidden(tx, ctx, nodeId, true)
    } else if (cameraId) {
      await setCameraDeleted(tx, ctx, cameraId, true)
    } else if (restoreId) {
      await setCameraDeleted(tx, ctx, restoreId, false)
    } else {
      throw new AppError('INVALID_STATE', '该操作没有产生可撤销的改动')
    }
    const [updated] = await tx
      .update(agentActions)
      .set({ undoneAt: new Date() })
      .where(eq(agentActions.id, actionId))
      .returning()
    if (!updated) throw notFound('操作')
    return toAction(updated)
  })
}
