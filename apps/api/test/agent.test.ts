import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { schema } from '@store/database'
import { AGENT_STREAM_MEDIA_TYPE, AgentStreamEventSchema } from '@store/shared'
import type {
  AgentAction,
  AgentMessage,
  AgentReply,
  AgentSession,
  DesignNode,
  NodeCreated,
} from '@store/shared'
import {
  createProject,
  createSpace,
  failUpdateOf,
  getNode,
  seedAsset,
  whiteChain,
} from './fixtures.ts'
import { createTestApp, png } from './helpers.ts'
import type { TestApp } from './helpers.ts'

async function projectWithSpace(t: TestApp) {
  const project = await createProject(t, { name: 'Agent 测试', shopType: 'island' })
  return { projectId: project.id, spaceNode: await createSpace(t, project.id) }
}

async function newSession(t: TestApp, projectId: string): Promise<AgentSession> {
  const response = await t.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/agent/sessions`,
    payload: {},
  })
  expect(response.statusCode).toBe(201)
  return response.json<AgentSession>()
}

type Call = { id: string; function: { name: string; arguments: string } }
const functionItems = (calls: Call[]) =>
  calls.map((call) => ({
    type: 'function_call',
    call_id: call.id,
    name: call.function.name,
    arguments: call.function.arguments,
  }))
const textItems = (text: string) => [{ type: 'message', content: [{ type: 'output_text', text }] }]
const toolReply = (calls: Call[]) =>
  Response.json({
    status: 'completed',
    output: functionItems(calls),
    usage: { input_tokens: 1000, output_tokens: 50 },
  })
const textReply = (text: string) =>
  Response.json({
    status: 'completed',
    output: textItems(text),
    usage: { input_tokens: 1000, output_tokens: 20 },
  })

describe('agent without a model', () => {
  let t: TestApp
  beforeAll(async () => {
    t = await createTestApp()
  })
  afterAll(async () => {
    await t.close()
  })

  it('keeps sessions but refuses to chat until a model is configured', async () => {
    const { projectId } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    expect(session.title).toBe('新对话')
    const list = await t.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/agent/sessions`,
    })
    expect(list.json<AgentSession[]>().map((s) => s.id)).toEqual([session.id])

    const response = await t.app.inject({
      method: 'POST',
      url: `/api/v1/agent/sessions/${session.id}/messages`,
      payload: { text: '帮我放一张中岛桌' },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json().error.message).toContain('Agent 模型')
  })

  it('undoes in one transaction: a failure on the second node leaves the first one shown', async () => {
    const { project, plan, white } = await whiteChain(t, { projectName: '撤销事务' })
    const session = await newSession(t, project.id)
    // An action that made two nodes, recorded the way the agent service does.
    const db = t.database.db
    const [message] = await db
      .insert(schema.agentMessages)
      .values({ sessionId: session.id, role: 'assistant', content: { text: '已生成' } })
      .returning()
    const [action] = await db
      .insert(schema.agentActions)
      .values({
        messageId: message?.id ?? '',
        toolName: 'generate_plans',
        input: {},
        result: { nodeIds: [plan.id, white.id] },
        status: 'succeeded',
        resultingNodeId: white.id,
      })
      .returning()
    const undo = () =>
      t.app.inject({ method: 'POST', url: `/api/v1/agent/actions/${action?.id}/undo` })
    const undoneAt = async () =>
      (
        await db
          .select()
          .from(schema.agentActions)
          .where(eq(schema.agentActions.id, action?.id ?? ''))
      )[0]?.undoneAt ?? null

    // Hiding the first node succeeds, hiding the second fails.
    const failing = failUpdateOf(t, schema.designNodes, 2)
    try {
      expect((await undo()).statusCode).toBe(500)
    } finally {
      failing.mockRestore()
    }
    expect((await getNode(t, plan.id)).hidden).toBe(false)
    expect((await getNode(t, white.id)).hidden).toBe(false)
    expect(await undoneAt()).toBeNull()

    // A clean undo hides both; undoing again is refused with the same answer as before.
    const undone = await undo()
    expect(undone.statusCode).toBe(200)
    expect(undone.json<AgentAction>().undoneAt).not.toBeNull()
    expect((await getNode(t, plan.id)).hidden).toBe(true)
    expect((await getNode(t, white.id)).hidden).toBe(true)
    const again = await undo()
    expect(again.statusCode).toBe(409)
    expect(again.json().error).toMatchObject({ code: 'INVALID_STATE', message: '该操作已撤销' })
  })
})

describe('agent through the company gateway', () => {
  let t: TestApp
  beforeAll(async () => {
    t = await createTestApp({
      INSTA360_AI_GATEWAY_KEY: 'fake-agent-key',
      INSTA360_AI_GATEWAY_BASE_URL: 'https://gateway.test/v1',
      AI_DAILY_BUDGET_CNY: '50',
    })
    await seedAsset(t)
  })
  afterAll(async () => {
    await t.close()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('streams text before completion, assembles tool calls and stores the final response', async () => {
    const { projectId, spaceNode } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    const listen = await t.app.listen({ host: '127.0.0.1', port: 0 })
    const nativeFetch = globalThis.fetch
    let finish = () => {}
    const final = new Promise<void>((resolve) => {
      finish = resolve
    })
    const encoder = new TextEncoder()
    const frame = (payload: unknown) => 'data: ' + JSON.stringify(payload) + '\r\n\r\n'
    const complete = (output: unknown[]) =>
      frame({
        type: 'response.completed',
        response: { status: 'completed', output, usage: { input_tokens: 100, output_tokens: 20 } },
      })
    const sseHeaders = { 'content-type': 'text/event-stream' }
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { body: string }) => {
        const request = JSON.parse(init.body)
        expect(url).toBe('https://gateway.test/v1/responses')
        expect(request).toMatchObject({ stream: true, store: false })
        if (calls++ === 0) {
          return new Response(
            frame({
              type: 'response.function_call_arguments.delta',
              item_id: 'fc_1',
              delta: '{"modelId":"asset-1",',
            }) +
              complete([
                { type: 'reasoning', id: 'rs_fake', encrypted_content: 'synthetic' },
                ...functionItems([
                  {
                    id: 'call_1',
                    function: {
                      name: 'place_item',
                      arguments: '{"modelId":"asset-1","along":"back"}',
                    },
                  },
                ]),
              ]),
            { headers: sseHeaders },
          )
        }
        expect(request.input.at(-1)).toMatchObject({
          type: 'function_call_output',
          call_id: 'call_1',
        })
        expect(request.input).toContainEqual(
          expect.objectContaining({ type: 'reasoning', id: 'rs_fake' }),
        )
        const first = encoder.encode(
          frame({ type: 'response.output_text.delta', delta: '**已放置' }),
        )
        const split = first.indexOf(0xe5) + 1
        return new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(first.slice(0, split))
              controller.enqueue(first.slice(split))
              await final
              controller.enqueue(
                encoder.encode(
                  frame({ type: 'response.output_text.delta', delta: '中岛桌**' }) +
                    complete(textItems('**已放置中岛桌**')),
                ),
              )
              controller.close()
            },
          }),
          { headers: sseHeaders },
        )
      }),
    )
    try {
      const response = await nativeFetch(
        listen + '/api/v1/agent/sessions/' + session.id + '/messages',
        {
          method: 'POST',
          headers: { accept: AGENT_STREAM_MEDIA_TYPE, 'content-type': 'application/json' },
          body: JSON.stringify({ text: '放一张中岛桌', nodeId: spaceNode.id }),
          signal: AbortSignal.timeout(8000),
        },
      )
      expect(response.headers.get('content-type')).toContain(AGENT_STREAM_MEDIA_TYPE)
      const reader = response.body?.getReader()
      if (!reader) throw new Error('缺少响应流')
      const decoder = new TextDecoder()
      let body = ''
      while (!body.includes('**已放置')) {
        const chunk = await reader.read()
        if (chunk.done) throw new Error('回复提前结束')
        body += decoder.decode(chunk.value, { stream: true })
      }
      expect(body).toContain('"type":"user"')
      expect(body).toContain('"type":"delta"')
      expect(body).not.toContain('"type":"done"')
      finish()
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        body += decoder.decode(chunk.value, { stream: true })
      }
      body += decoder.decode()
      const events = body
        .trim()
        .split('\n')
        .map((line) => AgentStreamEventSchema.parse(JSON.parse(line)))
      expect(events.at(-1)).toMatchObject({
        type: 'done',
        result: { reply: { content: { text: '**已放置中岛桌**' }, tokensIn: 100, tokensOut: 20 } },
      })
      const history = await t.app.inject({
        url: '/api/v1/agent/sessions/' + session.id + '/messages',
      })
      expect(history.json<AgentMessage[]>().flatMap((message) => message.actions)).toMatchObject([
        {
          toolName: 'place_item',
          status: 'succeeded',
          input: { modelId: 'asset-1', along: 'back' },
        },
      ])
    } finally {
      finish()
    }
  })

  it('answers through tools, makes a node per change and can undo it', async () => {
    const { projectId, spaceNode } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    const bodies: {
      input: {
        role?: string
        type?: string
        call_id?: string
        content?: unknown
        output?: string
      }[]
      tools?: unknown[]
    }[] = []
    const fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as (typeof bodies)[number]
      bodies.push(body)
      switch (bodies.length) {
        case 1:
          return toolReply([
            {
              id: 'call_1',
              function: { name: 'list_models', arguments: '{"function":"island_table"}' },
            },
          ])
        case 2:
          return toolReply([
            {
              id: 'call_2',
              function: { name: 'place_item', arguments: '{"modelId":"asset-1","along":"back"}' },
            },
          ])
        default:
          return textReply('已在后墙中间放了一张 1800 中岛桌。')
      }
    })
    vi.stubGlobal('fetch', fetchMock)

    const response = await t.app.inject({
      method: 'POST',
      url: `/api/v1/agent/sessions/${session.id}/messages`,
      payload: { text: '在后墙放一张中岛桌', nodeId: spaceNode.id },
    })
    expect(response.statusCode).toBe(200)
    const reply = response.json<AgentReply>()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    // The model is offered the tools and sees the project state up front.
    expect(bodies[0]?.tools?.length).toBeGreaterThan(5)
    expect(String(bodies[0]?.input[1]?.content)).toContain('"area_m2":48')
    // The tool result goes back under its call id.
    const toolTurn = bodies[1]?.input.find((m) => m.type === 'function_call_output')
    expect(toolTurn?.call_id).toBe('call_1')
    expect(String(toolTurn?.output)).toContain('asset-1')

    expect(reply.userMessage.content).toMatchObject({
      text: '在后墙放一张中岛桌',
      nodeId: spaceNode.id,
    })
    expect(reply.reply.content.text).toContain('中岛桌')
    expect(reply.reply.model).toBe('company-si-rules')
    expect(reply.currentNodeId).not.toBeNull()
    expect(reply.currentNodeId).not.toBe(spaceNode.id)

    const messages = (
      await t.app.inject({ method: 'GET', url: `/api/v1/agent/sessions/${session.id}/messages` })
    ).json<AgentMessage[]>()
    expect(messages.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
      'tool',
      'assistant',
    ])
    const actions = messages.flatMap((m) => m.actions)
    expect(actions.map((a) => [a.toolName, a.status])).toEqual([
      ['list_models', 'succeeded'],
      ['place_item', 'succeeded'],
    ])
    const placed = actions[1]
    expect(placed?.resultingNodeId).toBe(reply.currentNodeId)

    const node = (
      await t.app.inject({ method: 'GET', url: `/api/v1/nodes/${reply.currentNodeId}` })
    ).json<DesignNode>()
    expect(node).toMatchObject({
      kind: 'plan',
      parentId: spaceNode.id,
      origin: 'agent',
      name: '方案 A',
    })
    expect(node.layout?.items).toHaveLength(1)
    const item = node.layout?.items[0]
    // Against the back wall (z = 0), centred, long side along the wall (the model has no front),
    // kept the planner's 0.3 m off the lease line of an island shop.
    expect(item).toMatchObject({ assetId: 'asset-1', rotation: 90, w: 1.8, d: 1 })
    expect(item?.cx).toBeCloseTo(4, 2)
    expect(item?.cz).toBeCloseTo(0.8, 2)
    // The session took its title from the first message and booked the spend.
    const sessions = (
      await t.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/agent/sessions` })
    ).json<AgentSession[]>()
    expect(sessions[0]?.title).toBe('在后墙放一张中岛桌')
    expect(
      messages
        .filter((m) => m.role === 'assistant')
        .every((m) => m.costCny === 0 && m.tokensIn > 0),
    ).toBe(true)

    // Undo hides the node; a second undo and undoing a read-only call are refused.
    const undone = await t.app.inject({
      method: 'POST',
      url: `/api/v1/agent/actions/${placed?.id}/undo`,
    })
    expect(undone.statusCode).toBe(200)
    expect(undone.json<AgentAction>().undoneAt).not.toBeNull()
    const hidden = (
      await t.app.inject({ method: 'GET', url: `/api/v1/nodes/${reply.currentNodeId}` })
    ).json<DesignNode>()
    expect(hidden.hidden).toBe(true)
    expect(
      (await t.app.inject({ method: 'POST', url: `/api/v1/agent/actions/${placed?.id}/undo` }))
        .statusCode,
    ).toBe(409)
    expect(
      (await t.app.inject({ method: 'POST', url: `/api/v1/agent/actions/${actions[0]?.id}/undo` }))
        .statusCode,
    ).toBe(409)
  })

  it('continues from the node it just made and reports a failed tool to the model', async () => {
    const { projectId, spaceNode } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    const bodies: {
      input: { role?: string; type?: string; content?: unknown; output?: string }[]
    }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body) as (typeof bodies)[number])
        switch (bodies.length) {
          case 1:
            return toolReply([
              {
                id: 'a',
                function: { name: 'place_item', arguments: '{"modelId":"asset-1","along":"left"}' },
              },
              {
                id: 'b',
                function: {
                  name: 'place_item',
                  arguments: '{"modelId":"asset-9","along":"right"}',
                },
              },
            ])
          case 2:
            return toolReply([
              {
                id: 'c',
                function: { name: 'rotate_item', arguments: '{"itemId":"nope","rotation":90}' },
              },
            ])
          default:
            return textReply('放了一张，另一个模型不存在。')
        }
      }),
    )
    const response = await t.app.inject({
      method: 'POST',
      url: `/api/v1/agent/sessions/${session.id}/messages`,
      payload: { text: '左右各放一张桌子', nodeId: spaceNode.id },
    })
    expect(response.statusCode).toBe(200)
    const reply = response.json<AgentReply>()
    const messages = (
      await t.app.inject({ method: 'GET', url: `/api/v1/agent/sessions/${session.id}/messages` })
    ).json<AgentMessage[]>()
    const actions = messages.flatMap((m) => m.actions)
    expect(actions.map((a) => a.status)).toEqual(['succeeded', 'failed', 'failed'])
    expect(String(actions[1]?.result?.error)).toContain('asset-9')
    expect(String(actions[2]?.result?.error)).toContain('nope')
    // The second round saw the item the first round placed (the state moved on).
    const placedTurn = bodies[1]?.input.find((m) => m.type === 'function_call_output')
    // Long side along the left wall, 0.3 m inside it (island shop), nothing outside the boundary.
    expect(String(placedTurn?.output)).toContain('"cx_mm":800,"cz_mm":3000')
    expect(String(placedTurn?.output)).toContain('"rotation":0')
    expect(String(placedTurn?.output)).not.toContain('超出')
    expect(reply.currentNodeId).toBe(actions[0]?.resultingNodeId)
  })

  it('edits the space into a new space node and manages views, all undoable', async () => {
    const { projectId, spaceNode } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1
        return calls === 1
          ? toolReply([
              {
                id: 'e',
                function: {
                  name: 'edit_space',
                  arguments:
                    '{"height_mm":3500,"entrance":{"side":"right","width_mm":2000},"add_column":{"cx_mm":2000,"cz_mm":2000,"size_mm":500}}',
                },
              },
            ])
          : textReply('层高改为 3.5 m，入口挪到右墙，加了一根柱子。')
      }),
    )
    const edited = (
      await t.app.inject({
        method: 'POST',
        url: `/api/v1/agent/sessions/${session.id}/messages`,
        payload: { text: '层高 3500，入口放右边 2 米宽，2 米处加根柱子', nodeId: spaceNode.id },
      })
    ).json<AgentReply>()
    const spaceNodeId = edited.currentNodeId
    expect(spaceNodeId).not.toBe(spaceNode.id)
    const node = (
      await t.app.inject({ method: 'GET', url: `/api/v1/nodes/${spaceNodeId}` })
    ).json<DesignNode>()
    expect(node).toMatchObject({
      kind: 'space',
      parentId: spaceNode.id,
      origin: 'agent',
      name: '空间 · v2',
      sourceNodeId: spaceNode.id,
    })
    expect(node.space?.height).toBe(3.5)
    expect(node.space?.entrances).toEqual([{ kind: 'main', a: [8, 2], b: [8, 4] }])
    expect(node.space?.obstacles).toHaveLength(1)
    expect(node.space?.obstacles[0]?.polygon[0]).toEqual([1.75, 1.75])

    // A white model under a plan under the new space, so views exist.
    const plan = (
      await t.app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/nodes`,
        payload: {
          parentId: spaceNodeId,
          kind: 'plan',
          name: '方案',
          layout: { schemaVersion: 3, items: [] },
        },
      })
    ).json<NodeCreated>().node
    const white = (
      await t.app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/nodes`,
        payload: {
          parentId: plan.id,
          kind: 'white',
          name: '白模',
          layout: { schemaVersion: 3, items: [] },
        },
      })
    ).json<NodeCreated>().node
    calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1
        return calls === 1
          ? toolReply([
              {
                id: 'v',
                function: {
                  name: 'add_view',
                  arguments: '{"name":"收银台方向","across":0.9,"along":1.2,"height":0.4}',
                },
              },
              { id: 'l', function: { name: 'list_views', arguments: '{}' } },
            ])
          : textReply('加了一个视角。')
      }),
    )
    const viewed = (
      await t.app.inject({
        method: 'POST',
        url: `/api/v1/agent/sessions/${session.id}/messages`,
        payload: { text: '从右前方店外加个视角', nodeId: white.id },
      })
    ).json<AgentReply>()
    expect(viewed.currentNodeId).toBe(white.id)
    const actions = (
      await t.app.inject({ method: 'GET', url: `/api/v1/agent/sessions/${session.id}/messages` })
    )
      .json<AgentMessage[]>()
      .flatMap((m) => m.actions)
    const added = actions.find((a) => a.toolName === 'add_view')
    const listed = actions.find((a) => a.toolName === 'list_views')
    expect(added?.status).toBe('succeeded')
    expect(typeof added?.result?.cameraId).toBe('string')
    expect((listed?.result?.views as unknown[]).length).toBe(9)
    const cameras = async () =>
      (await t.app.inject({ method: 'GET', url: `/api/v1/nodes/${white.id}/cameras` })).json<{
        cameras: { id: string; deletedAt: string | null }[]
      }>().cameras
    expect((await cameras()).map((c) => c.id)).toContain(added?.result?.cameraId)

    // Undo removes the view again; the space edit is undone by hiding its node.
    expect(
      (await t.app.inject({ method: 'POST', url: `/api/v1/agent/actions/${added?.id}/undo` }))
        .statusCode,
    ).toBe(200)
    expect((await cameras()).map((c) => c.id)).not.toContain(added?.result?.cameraId)
    const spaceEdit = actions.find((a) => a.toolName === 'edit_space')
    expect(
      (await t.app.inject({ method: 'POST', url: `/api/v1/agent/actions/${spaceEdit?.id}/undo` }))
        .statusCode,
    ).toBe(200)
    expect(
      (
        await t.app.inject({ method: 'GET', url: `/api/v1/nodes/${spaceNodeId}` })
      ).json<DesignNode>().hidden,
    ).toBe(true)
  })

  it('keeps the requested screenshot and supplies it through the company gateway', async () => {
    const { projectId, spaceNode } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    const bodies: {
      input: { role?: string; type?: string; content?: unknown; output?: string }[]
    }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body) as (typeof bodies)[number])
        return textReply('看不了图，但布局我知道。')
      }),
    )
    const response = await t.app.inject({
      method: 'POST',
      url: `/api/v1/agent/sessions/${session.id}/messages`,
      payload: { text: '看看这张图', nodeId: spaceNode.id, planPng: png(4, 4).toString('base64') },
    })
    expect(response.statusCode).toBe(200)
    const reply = response.json<AgentReply>()
    expect(reply.userMessage.imageUrl).toMatch(/^\/api\/v1\/files\//)
    const last = bodies[0]?.input.at(-1)
    expect(last?.content).toMatchObject([
      { type: 'input_text', text: '看看这张图\n（附上了当前平面截图）' },
      { type: 'input_image' },
    ])
  })

  it('switches the SI style and saves the plan with its props swapped', async () => {
    // The two 1.2 m cabinets of SI_SWAP, sharing the seeded model file.
    const [file] = await t.database.db.select().from(schema.storedFiles).limit(1)
    for (const [id, siFamily, depth] of [
      ['asset-2595882', 'SI1.0', 0.45],
      ['asset-34327615', 'SI2.0', 0.54],
    ] as const) {
      await seedAsset(t, {
        id,
        name: '1.2米配件柜',
        variant: siFamily,
        si: siFamily,
        fn: 'accessory_cabinet',
        w: 1.2,
        d: depth,
        h: 2.4,
        front: '+Z',
        glbFileId: file?.id,
      })
    }
    const { projectId, spaceNode } = await projectWithSpace(t)
    const plan = (
      await t.app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/nodes`,
        payload: {
          parentId: spaceNode.id,
          kind: 'plan',
          name: '方案 A',
          layout: {
            schemaVersion: 3,
            items: [
              {
                id: 'c1',
                assetId: 'asset-2595882',
                function: 'accessory_cabinet',
                name: '1.2米配件柜',
                cx: 2,
                cz: 0.225,
                rotation: 0,
                w: 1.2,
                d: 0.45,
                h: 2.4,
              },
            ],
          },
        },
      })
    ).json<NodeCreated>().node
    const session = await newSession(t, projectId)
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1
        return calls === 1
          ? toolReply([
              { id: 's', function: { name: 'set_style', arguments: '{"siStyle":"SI2.0"}' } },
            ])
          : textReply('已切换为 SI2.0。')
      }),
    )
    const reply = (
      await t.app.inject({
        method: 'POST',
        url: `/api/v1/agent/sessions/${session.id}/messages`,
        payload: { text: '换成 SI2.0', nodeId: plan.id },
      })
    ).json<AgentReply>()
    expect(reply.currentNodeId).not.toBe(plan.id)
    const copy = (
      await t.app.inject({ method: 'GET', url: `/api/v1/nodes/${reply.currentNodeId}` })
    ).json<DesignNode>()
    expect(copy).toMatchObject({
      kind: 'plan',
      parentId: spaceNode.id,
      name: '方案 A · SI2.0',
      origin: 'agent',
    })
    expect(copy.layout?.items[0]).toMatchObject({ assetId: 'asset-34327615', cx: 2, cz: 0.27 })
    const project = (
      await t.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}` })
    ).json<{ siStyle: string }>()
    expect(project.siStyle).toBe('SI2.0')
  })

  it('keeps the user message when the model fails', async () => {
    const { projectId, spaceNode } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"down"}', { status: 500 })),
    )
    const response = await t.app.inject({
      method: 'POST',
      url: `/api/v1/agent/sessions/${session.id}/messages`,
      payload: { text: '你好', nodeId: spaceNode.id },
    })
    expect(response.statusCode).toBe(502)
    const messages = (
      await t.app.inject({ method: 'GET', url: `/api/v1/agent/sessions/${session.id}/messages` })
    ).json<AgentMessage[]>()
    expect(messages.map((m) => m.role)).toEqual(['user'])
  })
  it('rejects per-wall calls and saves one complete irregular outline from the original space', async () => {
    const { projectId, spaceNode } = await projectWithSpace(t)
    const session = await newSession(t, projectId)
    const call = (id: string, args: object) => ({
      id,
      function: { name: 'edit_space', arguments: JSON.stringify(args) },
    })
    const boundary = [
      [0, 0],
      [8000, 0],
      [8000, 3000],
      [6000, 3000],
      [6000, 6000],
      [0, 6000],
    ]
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          toolReply([call('a', { height_mm: 3300 }), call('b', { height_mm: 3400 })]),
        )
        .mockResolvedValueOnce(
          toolReply([
            call('c', {
              boundary_mm: boundary,
              entrances_mm: [{ kind: 'main', a: [0, 6000], b: [6000, 6000] }],
            }),
          ]),
        )
        .mockResolvedValueOnce(toolReply([call('d', { height_mm: 3800 })]))
        .mockResolvedValueOnce(textReply('已保存一版异形空间。')),
    )
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/v1/agent/sessions/' + session.id + '/messages',
      payload: { text: '请把异型平面的几面墙一次调整好', nodeId: spaceNode.id },
    })
    expect(response.statusCode).toBe(200)
    const { currentNodeId } = response.json<AgentReply>()
    const created = await getNode(t, currentNodeId!)
    expect(created).toMatchObject({
      kind: 'space',
      parentId: spaceNode.id,
      sourceNodeId: spaceNode.id,
    })
    expect(created.space?.boundary).toEqual(boundary.map(([x, z]) => [x! / 1000, z! / 1000]))
    const history = (
      await t.app.inject({ url: '/api/v1/agent/sessions/' + session.id + '/messages' })
    ).json<AgentMessage[]>()
    expect(history.flatMap((message) => message.actions).map((action) => action.status)).toEqual([
      'failed',
      'failed',
      'succeeded',
      'failed',
    ])
  })
})
