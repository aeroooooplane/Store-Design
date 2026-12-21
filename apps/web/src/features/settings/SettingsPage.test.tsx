import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AiOverview, CompanyGatewayUpdate } from '@store/shared'
import { json, notFound, stubFetch } from '../../test-utils/fake-api.ts'
import { renderWithClient } from '../../test-utils/render.tsx'
import { SettingsPage } from './SettingsPage.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('keeps one gateway form and saves the independent daily limit beside its field', async () => {
  const overview: AiOverview = {
    models: [],
    settings: {
      agentModel: null,
      recognitionModel: 'local',
      recognitionFallback: null,
      recognitionCloud: false,
    },
    budget: { day: '2026-12-10', limitCny: 10, spentCny: 0, remainingCny: 10, exceeded: false },
    companyGateway: {
      baseUrl: 'https://gateway.test/v1',
      model: 'company-model',
      hasKey: false,
      hasRuleIndex: true,
      editable: true,
    },
  }
  const edits: CompanyGatewayUpdate[] = []
  stubFetch(({ route, body }) => {
    if (route === 'GET /api/v1/ai') return json(200, overview)
    if (route === 'PATCH /api/v1/ai/company-gateway' && overview.companyGateway) {
      const change = body as CompanyGatewayUpdate
      edits.push(change)
      overview.companyGateway = {
        ...overview.companyGateway,
        baseUrl: change.baseUrl,
        model: change.model,
        protocol: change.protocol,
        hasKey: true,
      }
      return json(200, overview.companyGateway)
    }
    if (route === 'PATCH /api/v1/ai/budget') {
      const { limitCny } = body as { limitCny: number }
      overview.budget = { ...overview.budget, limitCny, remainingCny: limitCny }
      return json(200, overview.budget)
    }
    return notFound()
  })
  renderWithClient(<SettingsPage />, { router: true })
  expect((await screen.findByLabelText<HTMLInputElement>('API 地址')).value).toBe(
    'https://gateway.test/v1',
  )
  expect(screen.queryByLabelText('Agent')).toBeNull()
  expect(screen.queryByLabelText('云端识别')).toBeNull()
  expect(screen.queryByLabelText('识别失败后')).toBeNull()
  const key = screen.getByLabelText<HTMLInputElement>('API Key')
  expect(key.type).toBe('password')
  fireEvent.change(key, { target: { value: 'fake-gateway-key' } })
  fireEvent.change(screen.getByLabelText('API 地址'), {
    target: { value: 'https://api.deepseek.com' },
  })
  fireEvent.change(screen.getByLabelText('模型 ID'), { target: { value: 'deepseek-flash' } })
  fireEvent.change(screen.getByLabelText('接口协议'), { target: { value: 'chat-completions' } })
  fireEvent.click(screen.getByRole('button', { name: '保存网关配置' }))
  expect(await screen.findByText('已保存，下次模型调用生效。')).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('API Key').value).toBe('')
  expect(edits[0]).toMatchObject({
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    protocol: 'chat-completions',
    apiKey: 'fake-gateway-key',
  })
  expect(screen.getByLabelText<HTMLSelectElement>('接口协议').value).toBe('chat-completions')
  fireEvent.click(screen.getByRole('button', { name: '保存网关配置' }))
  await waitFor(() => expect(edits[1]).not.toHaveProperty('apiKey'))
  fireEvent.change(screen.getByLabelText('每日额度（元）'), { target: { value: '12.50' } })
  fireEvent.click(screen.getByRole('button', { name: '保存额度' }))
  expect(await screen.findByText(/工作台额度 12.5 元/)).toBeTruthy()
})
