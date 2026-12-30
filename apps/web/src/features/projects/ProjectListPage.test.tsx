import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Link, Route, Routes, useParams } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@store/shared'
import { makeProject as project } from '../../test-utils/factories.ts'
import { json, notFound, stubFetch } from '../../test-utils/fake-api.ts'
import { renderWithClient } from '../../test-utils/render.tsx'
import { ProjectListPage } from './ProjectListPage.tsx'
import { useProject } from './queries.ts'
import { ProjectCard } from '../workbench/ProjectCard.tsx'

/** In-memory stand-in for the API, recording every request the page makes. */
function fakeApi(initial: Project[]) {
  const projects = [...initial]
  let failCreate: { status: number; body: object } | null = null

  const { calls, fetchMock } = stubFetch(({ request, url, body, ifMatch }) => {
    if (request.method === 'GET' && url.pathname === '/api/v1/projects') {
      const deleted = url.searchParams.get('status') === 'deleted'
      const items = projects.filter(
        (p) =>
          (p.deletedAt !== null) === deleted &&
          (deleted || !!p.isHistorical === (url.searchParams.get('status') === 'history')),
      )
      return json(200, { items, total: items.length, page: 1, pageSize: 20 })
    }
    if (request.method === 'POST' && url.pathname === '/api/v1/projects') {
      if (failCreate) return json(failCreate.status, failCreate.body)
      const created = project({ ...(body as Partial<Project>), id: crypto.randomUUID() })
      projects.unshift(created)
      return json(201, created)
    }
    if (request.method === 'POST' && url.pathname === '/api/v1/projects/import') {
      const created = project({
        id: '33333333-3333-4333-8333-333333333333',
        name: '旧版备份项目',
      })
      projects.unshift(created)
      return json(201, {
        project: created,
        nodesImported: 3,
        draftImported: true,
        format: 'legacy',
        warnings: ['道具「旧款柜」与当前模型不符，已改为占位'],
      })
    }
    if (request.method === 'POST' && url.pathname.endsWith('/history-copy')) {
      const source = projects.find((p) => url.pathname.endsWith('/' + p.id + '/history-copy'))!
      expect(ifMatch).toBe('"1"')
      const copy = { ...source, id: 'copy', isHistorical: true }
      projects.push(copy)
      return json(201, copy)
    }
    const target = projects.find((p) => url.pathname === '/api/v1/projects/' + p.id)
    if (target && request.method === 'GET') return json(200, target)
    if (target && request.method === 'PATCH') {
      if (ifMatch !== '"' + target.revision + '"')
        return json(409, { error: { message: '版本已更新' } })
      const updated = { ...target, ...(body as Partial<Project>), revision: target.revision + 1 }
      projects[projects.indexOf(target)] = updated
      return json(200, updated)
    }
    if (request.method === 'POST' && url.pathname.endsWith('/restore')) {
      const target = projects.find((p) => url.pathname.endsWith('/' + p.id + '/restore'))
      if (!target) return notFound('项目不存在')
      target.deletedAt = null
      target.revision += 1
      return json(200, target)
    }
    if (request.method === 'DELETE') {
      const target = projects.find((p) => url.pathname.endsWith(p.id))
      if (!target) return notFound('项目不存在')
      target.deletedAt = '2026-10-09T03:00:00.000Z'
      target.revision += 1
      return json(200, target)
    }
    return notFound()
  })

  return {
    calls,
    fetchMock,
    failNextCreate(status: number, body: object) {
      failCreate = { status, body }
    },
  }
}

function renderPage() {
  return renderWithClient(<ProjectListPage />, { router: true })
}

let server: ReturnType<typeof fakeApi>

beforeEach(() => {
  server = fakeApi([
    project({}),
    project({
      id: '22222222-2222-4222-8222-222222222222',
      name: '澳门威尼斯人',
      shopType: 'island',
      storeType: 'camera_retailer',
      market: 'overseas',
      siStyle: 'SI2.0',
    }),
  ])
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
describe('ProjectListPage', () => {
  it('复制到历史项目只复制，原项目和副本分别打开', async () => {
    renderPage()
    const row = (await screen.findByText('南京德基')).closest('tr')!
    fireEvent.click(within(row).getByLabelText('更多操作'))
    fireEvent.click(within(row).getByText('复制到历史项目'))
    expect((await screen.findByText('打开副本')).getAttribute('href')).toBe('/projects/copy')
    expect(screen.getByText('南京德基')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '历史项目' }))
    const old = (await screen.findByText('南京德基')).closest('tr')!
    expect(screen.queryByText('澳门威尼斯人')).toBeNull()
    expect(within(old).queryByLabelText('更多操作')).toBeNull()
    expect(within(old).queryByText('复制到历史项目')).toBeNull()
    expect(within(old).getByRole('link', { name: '南京德基' }).getAttribute('href')).toBe(
      '/projects/copy',
    )
    fireEvent.click(screen.getByRole('button', { name: '返回项目' }))
    expect(await screen.findByText('南京德基')).toBeTruthy()
  })
  it('lists projects with Chinese labels', async () => {
    renderPage()
    const row = (await screen.findByText('澳门威尼斯人')).closest('tr')
    expect(row).not.toBeNull()
    const cells = within(row as HTMLElement)
    expect(cells.getByText('照材店')).toBeTruthy()
    expect(screen.getByText('待设置')).toBeTruthy()
    expect(cells.getByText('海外')).toBeTruthy()
    expect(cells.getByText('SI2.0')).toBeTruthy()
  })

  it('validates the name before calling the API', async () => {
    renderPage()
    await screen.findByText('南京德基')
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '新建项目' })).getByRole('button', {
        name: '新建项目',
      }),
    )
    expect(await screen.findByText('请填写项目名称（1–100 个字符）')).toBeTruthy()
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('creates a project with domestic/SI1.0 defaults and refreshes the list', async () => {
    renderPage()
    await screen.findByText('南京德基')
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
    fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '成都恒驰' } })
    fireEvent.change(screen.getByLabelText('店铺类型'), { target: { value: 'zone' } })
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '新建项目' })).getByRole('button', {
        name: '新建项目',
      }),
    )

    expect(await screen.findByText('成都恒驰')).toBeTruthy()
    const post = server.calls.find((c) => c.method === 'POST')
    expect(post?.body).toEqual({
      name: '成都恒驰',
      shopType: 'side_hall',
      storeType: 'zone',
      market: 'domestic',
      siStyle: 'SI1.0',
    })
  })

  it('通过项目标题旁修改旧项目的店铺类型，返回列表同步显示', async () => {
    function ProjectHeader() {
      const { id = '' } = useParams()
      const detail = useProject(id)
      return (
        <>
          {detail.data && (
            <ProjectCard project={detail.data} space={null} siStyle={detail.data.siStyle} />
          )}
          <Link to="/">返回项目列表</Link>
        </>
      )
    }

    renderWithClient(
      <Routes>
        <Route path="/" element={<ProjectListPage />} />
        <Route path="/projects/:id" element={<ProjectHeader />} />
      </Routes>,
      { router: true },
    )
    const legacy = (await screen.findByText('南京德基')).closest('tr') as HTMLElement
    fireEvent.click(within(legacy).getByRole('link', { name: '南京德基' }))
    const select = await screen.findByRole<HTMLSelectElement>('combobox', { name: '店铺类型' })
    expect(select.value).toBe('')
    fireEvent.change(select, { target: { value: 'exclusive' } })
    await waitFor(() => expect(select.value).toBe('exclusive'))
    expect(server.calls.find((call) => call.method === 'PATCH')).toMatchObject({
      ifMatch: '"1"',
      body: { storeType: 'exclusive' },
    })
    fireEvent.click(screen.getByRole('link', { name: '返回项目列表' }))
    const row = (await screen.findByText('南京德基')).closest('tr') as HTMLElement
    expect(within(row).getByText('专卖店')).toBeTruthy()
  })

  it('shows the server message and request id when creation fails', async () => {
    server.failNextCreate(429, {
      error: { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试', requestId: 'req-42' },
    })
    renderPage()
    await screen.findByText('南京德基')
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
    fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '任意' } })
    fireEvent.change(screen.getByLabelText('店铺类型'), { target: { value: 'exclusive' } })
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '新建项目' })).getByRole('button', {
        name: '新建项目',
      }),
    )
    const alert = await screen.findByText(/请求过于频繁/)
    expect(alert.textContent).toContain('req-42')
  })

  it('moves a project to the bin with its current revision as If-Match', async () => {
    renderPage()
    const row = (await screen.findByText('南京德基')).closest('tr') as HTMLElement
    if (!row.querySelector('details')!.open) fireEvent.click(within(row).getByLabelText('更多操作'))
    fireEvent.click(within(row).getByRole('button', { name: '移入回收站' }))
    fireEvent.click(within(row).getByRole('button', { name: '取消' }))
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false)
    fireEvent.click(within(row).getByRole('button', { name: '移入回收站' }))
    fireEvent.click(within(row).getByRole('button', { name: '确认移入' }))
    await waitFor(() => expect(screen.queryByText('南京德基')).toBeNull())
    const removal = server.calls.find((c) => c.method === 'DELETE')
    expect(removal).toMatchObject({
      path: '/api/v1/projects/11111111-1111-4111-8111-111111111111',
      ifMatch: '"1"',
    })
  })

  it('imports a project file and lists what was converted', async () => {
    renderPage()
    await screen.findByText('南京德基')
    const file = new File([JSON.stringify({ schemaVersion: 2, projects: [] })], 'backup.json', {
      type: 'application/json',
    })
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
    fireEvent.change(screen.getByLabelText('选择项目文件'), { target: { files: [file] } })

    expect(await screen.findByText(/已导入为新项目「旧版备份项目」/)).toBeTruthy()
    expect(screen.getByText('道具「旧款柜」与当前模型不符，已改为占位')).toBeTruthy()
    const post = server.calls.find((c) => c.path === '/api/v1/projects/import')
    expect(post?.body).toEqual({ data: { schemaVersion: 2, projects: [] } })
    const notice = screen.getByRole('status')
    expect(within(notice).getByRole('link', { name: '打开' }).getAttribute('href')).toBe(
      '/projects/33333333-3333-4333-8333-333333333333',
    )
  })

  it('refuses a file that is not JSON without calling the API', async () => {
    renderPage()
    await screen.findByText('南京德基')
    const file = new File(['不是 JSON'], 'x.json', { type: 'application/json' })
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
    fireEvent.change(screen.getByLabelText('选择项目文件'), { target: { files: [file] } })

    expect(await screen.findByText('这不是有效的项目文件（不是 JSON）')).toBeTruthy()
    expect(server.calls.some((c) => c.path.endsWith('/import'))).toBe(false)
  })

  it.each(['Esc', '点击外部'])(
    '普通项目只保留复制与回收两项，%s 关闭后重置待确认操作',
    async (method) => {
      renderPage()
      const row = (await screen.findByText('南京德基')).closest('tr')!
      const trigger = within(row).getByLabelText('更多操作')
      fireEvent.click(trigger)
      const menu = within(row.querySelector('details')!)
      expect(menu.queryByRole('link')).toBeNull()
      expect(menu.getAllByRole('button').map((item) => item.textContent)).toEqual([
        '复制到历史项目',
        '移入回收站',
      ])
      fireEvent.click(menu.getByText('移入回收站'))
      expect(document.activeElement).toBe(menu.getByText('取消'))
      if (method === 'Esc') {
        fireEvent.keyDown(document, { key: 'Escape' })
        expect(document.activeElement).toBe(trigger)
      } else {
        fireEvent.pointerDown(document.body)
      }
      await waitFor(() => expect(menu.queryByText('确认移入')).toBeNull())
      fireEvent.click(trigger)
      expect(menu.getByText('移入回收站')).toBeTruthy()
      expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false)
    },
  )

  it('历史项目行直接确认回收，取消、Esc 和点击外部均不提交', async () => {
    server = fakeApi([project({ isHistorical: true })])
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '历史项目' }))
    const row = (await screen.findByText('南京德基')).closest('tr')!
    const trigger = within(row).getByLabelText('移入回收站')
    const panel = trigger.closest('details')!
    expect(within(row).queryByLabelText('更多操作')).toBeNull()
    expect(within(row).queryByText('打开')).toBeNull()
    expect(within(row).queryByText('导出')).toBeNull()
    for (const action of ['取消', 'Esc', '外部']) {
      fireEvent.click(trigger)
      const cancel = await within(panel).findByRole('button', { name: '取消' })
      expect(document.activeElement).toBe(cancel)
      expect(within(panel).getByRole('button', { name: '确认移入' })).toBeTruthy()
      if (action === '取消') fireEvent.click(cancel)
      else if (action === 'Esc') fireEvent.keyDown(cancel, { key: 'Escape' })
      else fireEvent.pointerDown(document.body)
      expect(panel.open).toBe(false)
      if (action !== '外部') expect(document.activeElement).toBe(trigger)
      await waitFor(() => expect(within(panel).queryByText('确认移入')).toBeNull())
    }
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false)
  })

  it('确认移入后仅回收历史副本，恢复后仍为历史项目', async () => {
    server = fakeApi([project({ id: 'copy', name: '历史副本', isHistorical: true }), project({})])
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '历史项目' }))
    fireEvent.click(await screen.findByLabelText('移入回收站'))
    fireEvent.click(await screen.findByRole('button', { name: '确认移入' }))
    await waitFor(() => expect(screen.queryByText('历史副本')).toBeNull())
    expect(server.calls.filter((c) => c.method === 'DELETE')).toMatchObject([
      { path: '/api/v1/projects/copy', ifMatch: '"1"' },
    ])
    fireEvent.click(screen.getByRole('button', { name: '返回项目' }))
    expect(await screen.findByText('南京德基')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '回收站' }))
    const row = (await screen.findByText('历史副本')).closest('tr')!
    fireEvent.click(within(row).getByLabelText('更多操作'))
    fireEvent.click(within(row).getByRole('button', { name: '恢复至历史项目' }))
    await waitFor(() => expect(screen.queryByText('历史副本')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: '历史项目' }))
    expect(await screen.findByRole('link', { name: '历史副本' })).toBeTruthy()
  })

  it('opens a project by clicking a blank cell of its row', async () => {
    renderWithClient(
      <Routes>
        <Route path="/" element={<ProjectListPage />} />
        <Route path="/projects/:projectId" element={<p>工作台页面</p>} />
      </Routes>,
      { router: true },
    )
    const row = (await screen.findByText('澳门威尼斯人')).closest('tr') as HTMLElement
    fireEvent.click(within(row).getByText('照材店'))
    expect(await screen.findByText('工作台页面')).toBeTruthy()
  })
})
