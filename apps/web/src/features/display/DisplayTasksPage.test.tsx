import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within, waitFor } from '@testing-library/react'
import { Routes, Route, useParams } from 'react-router'
import { DisplayTaskSchema } from '@store/shared'
import { renderWithClient } from '../../test-utils/render.tsx'
import { stubFetch, json, notFound } from '../../test-utils/fake-api.ts'
import { DisplayTasksPage } from './DisplayTasksPage.tsx'
const id = '11111111-1111-4111-8111-111111111111',
  date = '2026-12-04T08:00:00.000Z'
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
function setup() {
  let deleted = false
  const task = DisplayTaskSchema.parse({
    id,
    name: '台湾展陈',
    market: 'overseas',
    siStyle: 'SI2.0',
    revision: 1,
    plan: null,
    render: null,
    state: {},
    exports: [],
    createdAt: date,
    updatedAt: date,
  })
  const api = stubFetch(({ method, url, body }) => {
    if (method === 'GET' && url.pathname.endsWith('/display-rules/current'))
      return json(200, {
        version: '2026-12-04',
        versions: ['2026-12-04', '2026-11-24'],
        importedAt: date,
        photos: [],
        rules: {
          version: '2026-12-04',
          source: '',
          notes: [],
          products: [{ id: 'p', category: '相机', name: '产品' }],
          trays: [{ id: 't', name: '托盘' }],
          layouts: [],
          modules: [],
          seatModules: [],
          photos: [],
          expected: [],
          units: [{ id: 'u', label: '组合', products: [{ product: 'p', count: 1 }], tray: 't' }],
        },
      })
    if (method === 'GET' && url.pathname === '/api/v1/display-tasks')
      return json(
        200,
        (url.searchParams.get('status') === 'deleted') === deleted
          ? [{ ...task, tables: 2, exported: true }]
          : [],
      )
    if (method === 'DELETE') {
      deleted = true
      return new Response(null, { status: 204 })
    }
    if (method === 'POST' && url.pathname.endsWith('/restore')) {
      deleted = false
      return new Response(null, { status: 204 })
    }
    if (method === 'POST' && url.pathname === '/api/v1/display-tasks')
      return json(201, { ...task, ...(body as object) })
    return notFound()
  })
  function Detail() {
    return <p>已进入 {useParams().id}</p>
  }
  renderWithClient(
    <Routes>
      <Route path="/" element={<DisplayTasksPage />} />
      <Route path="/display/:id" element={<Detail />} />
    </Routes>,
    { router: true },
  )
  return api
}
it('整行进入与更多操作分离，展陈回收站可恢复并可搜索', async () => {
  const api = setup()
  const row = (await screen.findByText('台湾展陈')).closest('tr')!
  expect(screen.queryByText('门店展陈方案')).toBeNull()
  fireEvent.click(within(row).getByLabelText('更多操作'))
  fireEvent.click(within(row).getByRole('button', { name: '移入回收站' }))
  expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false)
  fireEvent.click(within(row).getByRole('button', { name: '取消' }))
  fireEvent.click(within(row).getByRole('button', { name: '移入回收站' }))
  fireEvent.click(within(row).getByRole('button', { name: '确认移入' }))
  await waitFor(() => expect(screen.queryByText('台湾展陈')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: '回收站' }))
  const deleted = (await screen.findByText('台湾展陈')).closest('tr')!
  fireEvent.click(within(deleted).getByLabelText('更多操作'))
  fireEvent.click(within(deleted).getByRole('button', { name: '恢复' }))
  await waitFor(() => expect(screen.queryByText('台湾展陈')).toBeNull())
  expect(api.calls.some((c) => c.path.endsWith('/restore'))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '展陈' }))
  await screen.findByText('台湾展陈')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '不存在' } })
  expect(screen.queryByText('台湾展陈')).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
  fireEvent.click(screen.getByText('2 张桌子'))
  expect(await screen.findByText('已进入 ' + id)).toBeTruthy()
})
it('新建抽屉保留规则选择，关闭不提交，创建后进入对应展陈', async () => {
  const api = setup()
  await screen.findByText('台湾展陈')
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '新建展陈' }))
  fireEvent.click(screen.getByRole('button', { name: '关闭新建' }))
  expect(api.calls.some((c) => c.method === 'POST')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '新建展陈' }))
  const drawer = screen.getByRole('dialog', { name: '新建展陈' })
  const submit = within(drawer).getByRole('button', { name: '新建展陈' })
  expect((submit as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(within(drawer).getByLabelText('展陈名称'), { target: { value: '新展陈' } })
  const version = await within(drawer).findByLabelText('展陈版本')
  fireEvent.change(version, { target: { value: '2026-11-24' } })
  fireEvent.click(submit)
  expect(await screen.findByText('已进入 ' + id)).toBeTruthy()
  expect(api.calls.find((c) => c.method === 'POST')?.body).toMatchObject({
    name: '新展陈',
    market: 'domestic',
    siStyle: 'SI2.0',
    ruleVersion: '2026-11-24',
  })
})
