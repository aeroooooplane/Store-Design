import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AiOverview } from '@store/shared'
import { schema } from '@store/database'
import { beijingDay, recordUsage } from '../src/ai/budget.ts'
import { chat } from '../src/ai/chat.ts'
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
