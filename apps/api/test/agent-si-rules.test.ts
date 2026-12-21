import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AGENT_STREAM_MEDIA_TYPE, AgentStreamEventSchema } from '@store/shared'
import type { AgentReply, AgentSession, AiOverview, CompanyGateway } from '@store/shared'
import { schema } from '@store/database'
import { eq } from 'drizzle-orm'
import { findRulePages } from '../src/modules/agent/si-rules.ts'
import { createProject } from './fixtures.ts'
import { createTestApp } from './helpers.ts'
import type { TestApp } from './helpers.ts'

const pages = [
  { si: 'SI1.0', page: 4, text: '边厅通道净宽：试验规格甲。' },
  { si: 'SI2.0', page: 19, text: '边厅通道净宽：试验规格乙。' },
  { si: 'SI2.0', page: 5, text: '标准店入口标识。' },
] as const

it('uses the explicit SI edition, defaults to the project edition and finds both for comparison', () => {
  expect(findRulePages([...pages], 'SI1.0 边厅通道净宽是多少？', 'SI2.0')).toEqual([pages[0]])
  expect(findRulePages([...pages], '边厅通道净宽是多少？', 'SI2.0')).toEqual([pages[1]])
  expect(findRulePages([...pages], 'SI1.0 和 SI2.0 的通道净宽对比', 'SI2.0')).toEqual([
    pages[0],
    pages[1],
  ])
  expect(findRulePages([...pages], '火星的公转周期是多少？', 'SI2.0')).toEqual([])
})

describe('company gateway SI pilot', () => {
  let t: TestApp
  let directory: string

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'store-si-rules-'))
    const index = path.join(directory, 'si-rules.json')
    const storeRules = [{ title: '虚构建店流程 V1', page: 8, text: '建店进场报审使用试验表格丙。' }]
    await writeFile(index, JSON.stringify({ pages, storeRules }))
    t = await createTestApp({
      INSTA360_AI_GATEWAY_KEY: 'fake-company-key-for-tests',
      INSTA360_AI_GATEWAY_BASE_URL: 'https://company-gateway.test/v1/',
      SI_RULES_INDEX_PATH: index,
      STORAGE_ROOT: path.join(directory, 'storage'),
    })
  })
  afterEach(() => vi.unstubAllGlobals())
  afterAll(async () => {
    await t.close()
    await rm(directory, { recursive: true, force: true })
  })

  async function session() {
    const project = await createProject(t, { name: '仅本地的项目名称', shopType: 'island' })
    const reply = await t.app.inject({
      method: 'POST',
      url: '/api/v1/projects/' + project.id + '/agent/sessions',
      payload: {},
    })
    expect(reply.statusCode).toBe(201)
    return reply.json<AgentSession>()
  }

  it('streams an answer and physical-page references without transmitting the project or tools', async () => {
    const response = await t.app.inject({ url: '/api/v1/ai' })
    expect(response.json<AiOverview>().settings.agentModel).toBe('company-si-rules')
    const current = await session()
    const request = vi.fn(
      (url: string, init: { headers: NonNullable<RequestInit['headers']>; body: string }) => {
        expect(url).toBe('https://company-gateway.test/v1/responses')
        expect(new Headers(init.headers).get('authorization')).toBe(
          'Bearer fake-company-key-for-tests',
        )
        const payload = init.body
        expect(JSON.parse(payload)).toMatchObject({
          model: 'gpt-6.1-sol',
          stream: true,
          store: false,
        })
        expect(payload).toContain('试验规格乙')
        expect(payload).not.toContain('试验规格甲')
        expect(payload).not.toContain('仅本地的项目名称')
        expect(payload).not.toContain('place_item')
        const data = [
          { type: 'response.output_text.delta', delta: '试验答复【资料1】。' },
          {
            type: 'response.completed',
            response: {
              status: 'completed',
              output: [
                {
                  type: 'message',
                  content: [{ type: 'output_text', text: '试验答复【资料1】。' }],
                },
              ],
              usage: { input_tokens: 90, output_tokens: 18 },
            },
          },
        ].map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
        return new Response(data.join(''), { headers: { 'content-type': 'text/event-stream' } })
      },
    )
    vi.stubGlobal('fetch', request)
    const reply = await t.app.inject({
      method: 'POST',
      url: '/api/v1/agent/sessions/' + current.id + '/messages',
      headers: { accept: AGENT_STREAM_MEDIA_TYPE },
      payload: { text: 'SI2.0边厅通道净宽是多少？' },
    })
    expect(reply.statusCode).toBe(200)
    const events = reply.body
      .trim()
      .split('\n')
      .map((line) => AgentStreamEventSchema.parse(JSON.parse(line)))
    expect(events.map((event) => event.type)).toEqual(['user', 'delta', 'delta', 'done'])
    expect(events[1]).toMatchObject({ type: 'delta', text: '试验答复【资料1】。' })
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      result: { reply: { tokensIn: 90, tokensOut: 18, actions: [] } },
    })
    expect(reply.body).toContain('第 19 页')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('includes approved store-rule evidence for a workflow question', async () => {
    const current = await session()
    const request = vi.fn((_url: string, init: { body: string }) => {
      expect(init.body).toContain('试验表格丙')
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [{ type: 'output_text', text: '按试验表格丙报审【资料1】。' }],
          },
        ],
      })
    })
    vi.stubGlobal('fetch', request)
    const reply = await t.app.inject({
      method: 'POST',
      url: '/api/v1/agent/sessions/' + current.id + '/messages',
      payload: { text: '建店进场怎么报审？' },
    })
    expect(reply.statusCode).toBe(200)
    expect(reply.json<AgentReply>().reply.content.text).toContain('《虚构建店流程 V1》第 8 页')
    expect(request).toHaveBeenCalledOnce()
  })

  it('returns a local response when the manual has no relevant text', async () => {
    const current = await session()
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    const reply = await t.app.inject({
      method: 'POST',
      url: '/api/v1/agent/sessions/' + current.id + '/messages',
      payload: { text: 'SI2.0 手册有火星的公转周期吗？' },
    })
    expect(reply.statusCode).toBe(200)
    expect(reply.json<AgentReply>().reply.content.text).toContain(
      '没有在已接入的规则资料中找到足够依据',
    )
    expect(request).not.toHaveBeenCalled()
  })
  it('restricts settings writes to the local workbench and requires HTTPS', async () => {
    const options = {
      method: 'PATCH' as const,
      url: '/api/v1/ai/company-gateway',
      payload: {
        baseUrl: 'https://different.example/v1',
        model: 'another-model',
        apiKey: 'synthetic-key',
      },
    }
    const local = { host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' }
    expect(
      (
        await t.app.inject({
          ...options,
          headers: { ...local, origin: 'https://different.example' },
        })
      ).statusCode,
    ).toBe(403)
    expect(
      (await t.app.inject({ ...options, headers: local, remoteAddress: '192.0.2.10' })).statusCode,
    ).toBe(403)
    const invalid = await t.app.inject({
      ...options,
      headers: local,
      payload: { ...options.payload, baseUrl: 'http://different.example/v1' },
    })
    expect(invalid.statusCode).toBe(400)
  })

  it('persists a masked key and applies later edits to the next reply', async () => {
    const secret = 'synthetic-rotated-key'
    const target = {
      method: 'PATCH' as const,
      url: '/api/v1/ai/company-gateway',
      headers: { host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' },
    }
    const configured = await t.app.inject({
      ...target,
      payload: {
        baseUrl: 'https://company-gateway.test/v2/',
        model: 'synthetic-first',
        apiKey: secret,
      },
    })
    expect(configured.statusCode).toBe(200)
    expect(configured.json<CompanyGateway>()).toEqual({
      baseUrl: 'https://company-gateway.test/v2',
      model: 'synthetic-first',
      protocol: 'auto',
      hasKey: true,
      hasRuleIndex: true,
      editable: true,
    })
    expect(configured.body).not.toContain(secret)
    const rows = await t.database.db.select().from(schema.appSettings)
    const saved = rows.find((entry) => entry.key === 'ai.agent.company-gateway')
    expect(saved?.value).toMatchObject({
      model: 'synthetic-first',
      credentials: { 'https://company-gateway.test': expect.any(String) },
    })
    expect(JSON.stringify(saved)).not.toContain(secret)
    const { baseUrl, model, credentials } = saved?.value as {
      baseUrl: string
      model: string
      credentials: Record<string, string>
    }
    await t.database.db
      .update(schema.appSettings)
      .set({ value: { baseUrl, model, credential: credentials['https://company-gateway.test'] } })
      .where(eq(schema.appSettings.key, 'ai.agent.company-gateway'))
    const legacy = await t.app.inject({ url: '/api/v1/ai' })
    expect(legacy.json<AiOverview>().companyGateway?.hasKey).toBe(true)

    const current = await session()
    const request = vi.fn(
      (url: string, init: { headers: NonNullable<RequestInit['headers']>; body: string }) => {
        expect(url).toBe('https://company-gateway.test/v3/responses')
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + secret)
        expect(JSON.parse(init.body)).toMatchObject({ model: 'synthetic-second' })
        return Response.json({
          status: 'completed',
          output: [
            { type: 'message', content: [{ type: 'output_text', text: '测试回复【资料1】。' }] },
          ],
        })
      },
    )
    vi.stubGlobal('fetch', request)
    const updated = await t.app.inject({
      ...target,
      payload: { baseUrl: 'https://company-gateway.test/v3', model: 'synthetic-second' },
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json<CompanyGateway>().hasKey).toBe(true)
    const overview = await t.app.inject({ url: '/api/v1/ai' })
    expect(overview.body).not.toContain(secret)
    expect(
      overview.json<AiOverview>().models.find((option) => option.id === 'company-si-rules')?.label,
    ).toContain('synthetic-second')
    const answer = await t.app.inject({
      method: 'POST',
      url: '/api/v1/agent/sessions/' + current.id + '/messages',
      payload: { text: 'SI2.0 边厅通道净宽是多少？' },
    })
    expect(answer.statusCode).toBe(200)
    expect(request).toHaveBeenCalledOnce()
  })
  it('switches API origins and protocols, keeping each origin’s credential separate', async () => {
    const endpoint = 'https://api.deepseek.com'
    const key = 'synthetic-deepseek-key'
    const target = {
      method: 'PATCH' as const,
      url: '/api/v1/ai/company-gateway',
      headers: { host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' },
    }
    const current = await session()
    const ask = () =>
      t.app.inject({
        method: 'POST',
        url: '/api/v1/agent/sessions/' + current.id + '/messages',
        payload: { text: 'SI2.0 边厅通道净宽是多少？' },
      })
    const request = vi.fn(
      (_url: string, _init: { headers: NonNullable<RequestInit['headers']>; body: string }) =>
        Response.json({
          choices: [{ message: { content: '测试回复【资料1】。' } }],
        }),
    )
    vi.stubGlobal('fetch', request)
    const setProvider = (baseUrl: string, model: string, apiKey?: string) =>
      t.app.inject({ ...target, payload: { baseUrl, model, apiKey, protocol: 'auto' } })

    const unconfigured = await setProvider(endpoint, 'deepseek-flash')
    expect(unconfigured.statusCode).toBe(200)
    expect(unconfigured.json<CompanyGateway>().hasKey).toBe(false)
    expect((await ask()).statusCode).toBe(400)
    expect(request).not.toHaveBeenCalled()

    const deepSeek = await setProvider(endpoint, 'deepseek-flash', key)
    expect(deepSeek.statusCode).toBe(200)
    expect(deepSeek.json<CompanyGateway>()).toMatchObject({ baseUrl: endpoint, hasKey: true })
    expect(deepSeek.body).not.toContain(key)
    expect((await ask()).statusCode).toBe(200)
    const [url, init] = request.mock.calls[0]!
    expect(url).toBe(endpoint + '/chat/completions')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + key)
    expect(JSON.parse(init.body)).toMatchObject({
      model: 'deepseek-flash',
      messages: expect.any(Array),
    })

    const company = await setProvider('https://company-gateway.test/v1', 'company-model')
    expect(company.json<CompanyGateway>().hasKey).toBe(true)
    const back = await setProvider(endpoint + '/', 'deepseek-flash')
    expect(back.json<CompanyGateway>()).toMatchObject({ baseUrl: endpoint, hasKey: true })
    expect((await ask()).statusCode).toBe(200)
    expect(new Headers(request.mock.calls[1]![1].headers).get('authorization')).toBe(
      'Bearer ' + key,
    )
  })
})
