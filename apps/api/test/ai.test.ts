import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AiOverview } from '@store/shared'
import { schema } from '@store/database'
import { beijingDay, recordUsage } from '../src/ai/budget.ts'
import { chat, chatWithGateway } from '../src/ai/chat.ts'
import { loadConfig } from '../src/config/env.ts'
import { createTestApp } from './helpers.ts'
import type { TestApp } from './helpers.ts'

const GATEWAY = {
  INSTA360_AI_GATEWAY_BASE_URL: 'https://gateway.test/v1',
  INSTA360_AI_GATEWAY_KEY: 'fake-gateway-key',
  AI_DAILY_BUDGET_CNY: '10',
}
const text = {
  purpose: 'agent' as const,
  modelId: 'company-si-rules',
  messages: [{ role: 'user' as const, content: '你好' }],
}

it('rolls the ledger over at midnight in Beijing', () => {
  expect(beijingDay(new Date('2026-10-11T15:59:00Z'))).toBe('2026-10-11')
  expect(beijingDay(new Date('2026-10-11T16:00:00Z'))).toBe('2026-10-12')
})

it('ignores historical direct-provider credentials and provides local recognition', async () => {
  const env = {
    DEEPSEEK_API_KEY: 'synthetic-legacy-key',
    DASHSCOPE_API_KEY: 'synthetic-legacy-key',
  }
  const t = await createTestApp(env)
  try {
    const overview = (await t.app.inject({ url: '/api/v1/ai' })).json<AiOverview>()
    expect(overview.models.map((m) => m.id)).toEqual(['local'])
    expect(overview.settings).toEqual({
      agentModel: null,
      recognitionModel: 'local',
      recognitionFallback: null,
      recognitionCloud: false,
    })
    const attempt = vi.fn()
    vi.stubGlobal('fetch', attempt)
    await expect(
      chat(t.database.db, loadConfig(env), { ...text, modelId: 'deepseek-flash' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    expect(attempt).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
    await t.close()
  }
})

describe('company gateway dispatch and daily budget', () => {
  let t: TestApp
  beforeAll(async () => {
    t = await createTestApp(GATEWAY)
  })
  afterEach(() => vi.unstubAllGlobals())
  afterAll(async () => {
    await t.close()
  })

  it('offers exactly one remote model for chat and pictures and books gateway usage', async () => {
    const result = (await t.app.inject({ url: '/api/v1/ai' })).json<AiOverview>()
    expect(result.models.map((model) => model.id)).toEqual(['local', 'company-si-rules'])
    expect(result.models[1]).toMatchObject({ vision: true, purposes: ['agent', 'recognition'] })
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: { body: string }) => {
        expect(url).toBe('https://gateway.test/v1/responses')
        expect(JSON.parse(init.body)).toMatchObject({ store: false, model: 'gpt-6.1-sol' })
        return Response.json({
          status: 'completed',
          output: [{ type: 'message', content: [{ type: 'output_text', text: '你好' }] }],
          usage: { input_tokens: 18, output_tokens: 5 },
        })
      }),
    )
    const reply = await chat(t.database.db, loadConfig(GATEWAY), text)
    expect(reply).toMatchObject({
      model: 'company-si-rules',
      text: '你好',
      tokensIn: 18,
      tokensOut: 5,
    })
    expect(await t.database.db.select().from(schema.aiUsage)).toEqual([
      expect.objectContaining({ provider: 'company-gateway', tokensIn: 18, tokensOut: 5 }),
    ])
  })

  it('does not expose a gateway error body or fall back to another provider', async () => {
    const call = vi.fn(() => new Response('synthetic-sensitive-payload', { status: 429 }))
    vi.stubGlobal('fetch', call)
    await expect(chat(t.database.db, loadConfig(GATEWAY), text)).rejects.toMatchObject({
      code: 'UPSTREAM_FAILED',
      message: expect.stringContaining('HTTP 429'),
    })
    expect(call).toHaveBeenCalledOnce()
  })

  it('streams Chat Completions tool calls and sends tool results back in the same format', async () => {
    const ai = {
      ...loadConfig(GATEWAY).ai,
      gatewayProtocol: 'chat-completions' as const,
    }
    const tools = [{ name: 'read_plan', description: '查看平面', parameters: { type: 'object' } }]
    const onText = vi.fn()
    const events = [
      { choices: [{ delta: { content: '查看中' } }] },
      {
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'call_1', function: { name: 'read_plan', arguments: '{}' } },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      },
      { choices: [], usage: { prompt_tokens: 12, completion_tokens: 4 } },
    ]
    const stream =
      events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n'
    const request = vi
      .fn<(url: string, init: { body: string }) => Response>()
      .mockReturnValueOnce(
        new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
      )
      .mockReturnValueOnce(Response.json({ choices: [{ message: { content: '看到了' } }] }))
    vi.stubGlobal('fetch', request)

    const first = await chatWithGateway(t.database.db, ai, { ...text, tools, onText })
    expect(first).toMatchObject({
      text: '查看中',
      toolCalls: [{ id: 'call_1', name: 'read_plan', arguments: {} }],
      tokensIn: 12,
      tokensOut: 4,
    })
    expect(onText).toHaveBeenCalledWith('查看中')
    expect(request.mock.calls[0]?.[0]).toBe('https://gateway.test/v1/chat/completions')
    expect(JSON.parse(request.mock.calls[0]![1].body)).toMatchObject({
      stream: true,
      tools: [{ type: 'function', function: tools[0] }],
    })

    const second = await chatWithGateway(t.database.db, ai, {
      ...text,
      tools,
      messages: [
        ...text.messages,
        { role: 'assistant', content: first.text, toolCalls: first.toolCalls },
        { role: 'tool', content: '平面内容', toolCallId: 'call_1' },
      ],
    })
    expect(second.text).toBe('看到了')
    expect(JSON.parse(request.mock.calls[1]![1].body).messages).toEqual([
      ...text.messages,
      {
        role: 'assistant',
        content: '查看中',
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'read_plan', arguments: '{}' } },
        ],
      },
      { role: 'tool', content: '平面内容', tool_call_id: 'call_1' },
    ])
  })

  it('applies the saved daily limit to every call without restarting', async () => {
    await recordUsage(t.database.db, {
      purpose: 'agent',
      provider: 'historical',
      model: 'prior',
      tokensIn: 100,
      tokensOut: 80,
      costCny: 2,
    })
    const headers = { host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' }
    const edit = { method: 'PATCH' as const, url: '/api/v1/ai/budget', payload: { limitCny: 2 } }
    expect(
      (await t.app.inject({ ...edit, headers: { ...headers, origin: 'https://external.test' } }))
        .statusCode,
    ).toBe(403)
    const saved = await t.app.inject({ ...edit, headers })
    expect(saved.json()).toMatchObject({
      limitCny: 2,
      spentCny: 2,
      remainingCny: 0,
      exceeded: true,
    })
    const call = vi.fn()
    vi.stubGlobal('fetch', call)
    await expect(chat(t.database.db, loadConfig(GATEWAY), text)).rejects.toMatchObject({
      code: 'BUDGET_EXCEEDED',
    })
    expect(call).not.toHaveBeenCalled()
  })
})
