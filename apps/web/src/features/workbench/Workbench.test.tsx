import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { followSpaceWalls, rectangleSpace } from '@store/shared'
import type { Asset, DesignNode, Draft, Layout, LayoutItem, Project, Space } from '@store/shared'
import { makeAsset, makeCamera, makeNode, makeProject } from '../../test-utils/factories.ts'
import { json, stubFetch } from '../../test-utils/fake-api.ts'
import { renderWithClient } from '../../test-utils/render.tsx'
import { Workbench } from './Workbench.tsx'
import type { SpaceSketch } from './space-capture/space-sketch.ts'

const PID = '11111111-1111-4111-8111-111111111111'
const S1 = '22222222-2222-4222-8222-222222222222'
const P1 = '33333333-3333-4333-8333-333333333333'
const P2 = '44444444-4444-4444-8444-444444444444'

const project = makeProject({ id: PID })

const table: LayoutItem = {
  id: 'island_table-1',
  assetId: null,
  function: 'island_table',
  name: '中岛桌',
  cx: 4,
  cz: 3,
  rotation: 0,
  w: 1.8,
  d: 0.9,
  h: 0.9,
  placeholder: true,
  locked: false,
}
const layout = (items: LayoutItem[]): Layout => ({ schemaVersion: 3, items, planning: null })

function designNode(
  id: string,
  parentId: string | null,
  overrides: Partial<DesignNode> = {},
): DesignNode {
  return makeNode(id, parentId, {
    projectId: PID,
    space: parentId === null ? rectangleSpace(8, 6, 3.2) : null,
    layout: parentId === null ? null : layout([table]),
    ...overrides,
  })
}

/** A catalogue model with just what the workbench reads. */
function catalogAsset(
  id: string,
  siFamily: string,
  w: number,
  d: number,
  front: Asset['front'],
): Asset {
  return makeAsset({
    id,
    name: `${siFamily} 1.2米配件柜`,
    standardName: '1.2米配件柜',
    siFamily,
    function: 'accessory_cabinet',
    footprint: { w, d, h: 2.4 },
    front,
  })
}

/** In-memory stand-in for the node, draft, asset and layout APIs. */
function fakeApi(
  nodes: DesignNode[],
  draft: Draft | null,
  assets: Asset[] = [],
  options: {
    failCreate?: boolean
    failDraftSave?: boolean
    failSpaceSave?: boolean
    beforeSpaceSave?: () => Promise<void> | undefined
  } = {},
) {
  const state = {
    nodes: [...nodes],
    drafts: new Map(draft ? [[draft.baseNodeId, draft]] : []),
    project,
  }
  const fail = (status: number, code: string, message = code) =>
    json(status, { error: { code, message, requestId: 'r' } })

  function effectiveSpace(node: DesignNode): Space | null {
    const parent = state.nodes.find((candidate) => candidate.id === node.parentId)
    return node.space ?? (parent ? effectiveSpace(parent) : null)
  }
  const { calls, fetchMock } = stubFetch(async ({ request, url, route, body, ifMatch }) => {
    if (route === `GET /api/v1/projects/${PID}/nodes`) {
      const summaries = state.nodes.map(({ projectId: _p, space: _s, layout: _l, ...s }) => s)
      return json(200, { projectId: PID, nodes: summaries })
    }
    if (route === `GET /api/v1/projects/${PID}/drafts`) {
      return json(200, { drafts: [...state.drafts.values()] })
    }
    if (route === `PUT /api/v1/projects/${PID}/draft`) {
      if (options.failDraftSave) return fail(500, 'SAVE_FAILED', '草稿保存失败')
      const put = body as Pick<Draft, 'baseNodeId' | 'layout'>
      const current = state.drafts.get(put.baseNodeId)
      if (current && ifMatch === null) return fail(428, 'REVISION_REQUIRED')
      if (ifMatch !== (current ? `"${current.revision}"` : null))
        return fail(409, 'REVISION_CONFLICT')
      const saved = {
        projectId: PID,
        ...put,
        revision: (current?.revision ?? 0) + 1,
        updatedAt: '2026-10-09T04:00:00.000Z',
      }
      state.drafts.set(put.baseNodeId, saved)
      return json(200, { draft: saved, issues: [] })
    }
    if (route === `DELETE /api/v1/projects/${PID}/draft`) {
      const baseNodeId = url.searchParams.get('baseNodeId') ?? ''
      const current = state.drafts.get(baseNodeId)
      if (!current || ifMatch !== `"${current.revision}"`) return fail(409, 'REVISION_CONFLICT')
      state.drafts.delete(baseNodeId)
      return new Response(null, { status: 204 })
    }
    if (route === `POST /api/v1/projects/${PID}/nodes`) {
      if (options.failCreate) {
        return fail(400, 'VALIDATION_FAILED', '进入三维效果前须先解决越界、重叠等问题')
      }
      const input = body as Partial<DesignNode> & Pick<DesignNode, 'kind' | 'name' | 'parentId'>
      const created = designNode(crypto.randomUUID(), input.parentId, {
        ...input,
        space: input.space ?? null,
        layout: input.layout ?? null,
        strategy: input.strategy ?? null,
        siStyle: input.siStyle ?? null,
      })
      state.nodes.push(created)
      return json(201, { node: { ...created, space: effectiveSpace(created) }, issues: [] })
    }
    if (route === 'GET /api/v1/assets') return json(200, { items: assets, total: assets.length })
    if (route === `PATCH /api/v1/projects/${PID}`) {
      state.project = {
        ...state.project,
        ...(body as Partial<Project>),
        revision: state.project.revision + 1,
      }
      return json(200, state.project)
    }
    if (request.method === 'GET' && url.pathname.endsWith('/cameras')) {
      const nodeId = url.pathname.split('/')[4] ?? P2
      return json(200, { nodeId, cameras: [makeCamera(0, nodeId, '正面鸟瞰')] })
    }

    const spaceEdit = /^PATCH \/api\/v1\/nodes\/([^/]+)\/space$/.exec(route)
    if (spaceEdit) {
      await options.beforeSpaceSave?.()
      if (options.failSpaceSave) return fail(500, 'SPACE_SAVE_FAILED', '门头保存失败')
      const row = state.nodes.find((node) => node.id === spaceEdit[1])
      const prior = row && effectiveSpace(row)
      if (!row || !prior) return fail(404, 'NOT_FOUND')
      const { space } = body as { space: Space }
      state.nodes = state.nodes.map((node) =>
        node.id === row.id
          ? { ...node, space, layout: node.layout && followSpaceWalls(node.layout, prior, space) }
          : node.parentId === row.id && !node.space
            ? { ...node, space: prior }
            : node,
      )
      return json(200, { node: state.nodes.find((node) => node.id === row.id), issues: [] })
    }
    if (request.method === 'GET' && url.pathname.startsWith('/api/v1/nodes/')) {
      const found = state.nodes.find((n) => url.pathname.endsWith(n.id))
      return found ? json(200, { ...found, space: effectiveSpace(found) }) : fail(404, 'NOT_FOUND')
    }
    if (route === 'POST /api/v1/layouts/generate') {
      const { space } = body as { space: unknown }
      const candidates = (['max', 'area', 'min'] as const).map((strategy, i) => ({
        strategy,
        layout: layout([table].slice(0, i === 2 ? 0 : 1)),
        issues: [],
        notes: [],
      }))
      return json(200, { space, candidates })
    }
    return fail(404, 'NOT_FOUND')
  })

  return { state, calls, fetchMock }
}

function renderWorkbench(search = '') {
  const router = createMemoryRouter(
    [{ path: '/projects/:projectId', element: <Workbench project={project} /> }],
    { initialEntries: [`/projects/${PID}${search}`] },
  )
  return { ...renderWithClient(<RouterProvider router={router} />), router }
}

async function connectSpaceCanvas() {
  const frame = await screen.findByTitle<HTMLIFrameElement>('空间画布')
  const port = { close: vi.fn(), postMessage: vi.fn(), onmessage: (_event: MessageEvent) => {} }
  vi.stubGlobal(
    'MessageChannel',
    class {
      port1 = port
      port2 = {}
    },
  )
  const connect = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  fireEvent.load(frame)
  const initial = connect.mock.calls[0]?.[0] as { state: SpaceSketch; submitLabel?: string }
  return {
    ...initial,
    result: port.postMessage,
    confirm: (draft: SpaceSketch) =>
      port.onmessage(new MessageEvent('message', { data: { type: 'submit', state: draft } })),
  }
}

let server: ReturnType<typeof fakeApi>
const confirm = vi.fn(() => true)

beforeAll(() => {
  // jsdom has no SVG layout; without a screen matrix the editor selects but does not drag.
  if (!('getScreenCTM' in SVGSVGElement.prototype)) {
    Object.defineProperty(SVGSVGElement.prototype, 'getScreenCTM', { value: () => null })
  }
})

beforeEach(() => {
  confirm.mockClear()
  vi.stubGlobal('confirm', confirm)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Workbench', () => {
  it('收起和展开预览保留主视图及图形节点，工具栏换图时小窗保持收起', async () => {
    server = fakeApi([designNode(S1, null), designNode(P1, S1)], null)
    const { container } = renderWorkbench(`?node=${P1}`)
    const collapse = await screen.findByRole('button', { name: '收起预览小窗' })
    const originalMain = container.querySelector('.view-main')
    const originalMini = container.querySelector('.view-mini')
    const plan = originalMini?.querySelector('svg.plan')
    expect(plan).toBeTruthy()
    fireEvent.click(collapse)
    expect(container.querySelector('.view-main')).toBe(originalMain)
    expect(originalMini?.getAttribute('aria-hidden')).toBe('true')
    expect(originalMini?.hasAttribute('inert')).toBe(true)
    const expand = screen.getByRole('button', { name: '展开预览小窗' })
    expect(document.activeElement).toBe(expand)
    expect(screen.queryByRole('button', { name: '切换到平面' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '平面' }))
    expect(container.querySelector('.view-main')).toBe(originalMini)
    expect(container.querySelector('.view-main svg.plan')).toBe(plan)
    expect(originalMain?.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('.view-mini')?.classList.contains('is-collapsed')).toBe(true)
    fireEvent.click(expand)
    const nextCollapse = screen.getByRole('button', { name: '收起预览小窗' })
    expect(document.activeElement).toBe(nextCollapse)
    expect(originalMain?.hasAttribute('inert')).toBe(false)
    expect(originalMain?.hasAttribute('aria-hidden')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '切换到三维' }))
    expect(container.querySelector('.view-main')).toBe(originalMain)
    expect(container.querySelector('.view-mini svg.plan')).toBe(plan)
    expect(server.state.drafts.size).toBe(0)
  })

  it.each(['SI1.0', 'SI2.0'] as const)(
    '墙面基层左栏在%s下独立选材、保留选择并保存重开',
    async (siStyle) => {
      const walls: Layout = {
        ...layout([]),
        fixtures: [
          { id: 'base-a', kind: 'hollow_partition', cx: 2, cz: 2, w: 2, d: 0.2, h: 3.2 },
          { id: 'base-b', kind: 'hollow_partition', cx: 5, cz: 3, w: 0.2, d: 2, h: 1.2 },
        ],
      }
      server = fakeApi(
        [designNode(S1, null, { name: '墙面基层验收', layout: walls, siStyle })],
        null,
      )
      const view = renderWorkbench(`?node=${S1}&mode=placement`)
      await screen.findByRole('heading', { name: '墙面基层验收' })
      fireEvent.click(screen.getByRole('tab', { name: '空间' }))
      const card = within(screen.getByRole('region', { name: '墙面基层' }))
      expect(card.getByRole('heading', { name: '墙面基层 2 件' })).toBeTruthy()
      expect(card.queryByText(/mm/)).toBeNull()
      expect(server.state.drafts.size).toBe(0)
      const second = card.getByRole('button', { name: '墙面基层02' })
      fireEvent.click(second)
      expect(second.getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('spinbutton', { name: /长度/ })).toBeTruthy()
      fireEvent.click(card.getByRole('button', { name: '墙面基层01：白色磨砂石膏板' }))
      expect(second.getAttribute('aria-pressed')).toBe('true')
      expect(
        card
          .getByRole('button', { name: '墙面基层01：白色磨砂石膏板' })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        card
          .getByRole('button', {
            name: `墙面基层02：${siStyle} ${siStyle === 'SI1.0' ? '灰色' : '黑色'}铝塑板`,
          })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      fireEvent.click(screen.getByRole('button', { name: '撤回' }))
      expect(
        card
          .getByRole('button', { name: '墙面基层01：白色磨砂石膏板' })
          .getAttribute('aria-pressed'),
      ).toBe('false')
      fireEvent.click(screen.getByRole('button', { name: '重做' }))
      await waitFor(() =>
        expect(server.state.drafts.get(S1)?.layout.fixtures?.[0]?.finish).toBe(
          'matte_white_gypsum',
        ),
      )
      expect(server.state.drafts.get(S1)?.layout.fixtures?.[1]?.finish).toBeUndefined()
      expect(server.state.nodes[0]?.layout).toEqual(walls)
      view.unmount()
      renderWorkbench(`?node=${S1}&mode=placement`)
      await screen.findByRole('heading', { name: '墙面基层验收' })
      fireEvent.click(screen.getByRole('tab', { name: '空间' }))
      expect(
        screen
          .getByRole('button', { name: '墙面基层01：白色磨砂石膏板' })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      const otherSi = siStyle === 'SI1.0' ? 'SI2.0' : 'SI1.0'
      fireEvent.click(screen.getByRole('button', { name: otherSi }))
      await screen.findByRole('heading', { name: '墙面基层验收 · v2' }, { timeout: 5000 })
      expect(
        screen
          .getByRole('button', { name: '墙面基层01：白色磨砂石膏板' })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        screen
          .getByRole('button', {
            name: `墙面基层02：${otherSi} ${otherSi === 'SI1.0' ? '灰色' : '黑色'}铝塑板`,
          })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(server.state.nodes.at(-1)?.layout?.fixtures?.[0]?.finish).toBe('matte_white_gypsum')
      expect(server.state.nodes.at(-1)?.layout?.fixtures?.[1]?.finish).toBeUndefined()
    },
  )

  it('copies a furniture snapshot, pastes or duplicates it, and keeps text shortcuts native', async () => {
    server = fakeApi([designNode(S1, null), designNode(P1, S1)], null)
    const { container } = renderWorkbench(`?node=${P1}`)
    await screen.findByRole('button', { name: '撤回' })
    fireEvent.click(screen.getByRole('button', { name: '平面' }))
    const count = () => container.querySelectorAll('.view-main .plan-item').length
    const canvas = screen.getByLabelText(/平面画布/)
    const tableShape = container.querySelector('.view-main [data-item-id="island_table-1"]')!
    expect(fireEvent.keyDown(canvas, { key: 'v', ctrlKey: true })).toBe(true)
    fireEvent.pointerDown(tableShape)
    const position = screen.getByRole('spinbutton', { name: '水平位置' })
    expect(fireEvent.keyDown(position, { key: 'c', ctrlKey: true })).toBe(true)
    expect(screen.queryByText(/已复制「中岛桌」/)).toBeNull()
    expect(fireEvent.keyDown(canvas, { key: 'c', ctrlKey: true })).toBe(false)
    expect(screen.getByRole('button', { name: '复制同款' })).toBeTruthy()
    expect(count()).toBe(1)
    expect(fireEvent.keyDown(position, { key: 'v', ctrlKey: true })).toBe(true)
    expect(count()).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: '顺时针旋转 90°' }))
    expect(fireEvent.keyDown(canvas, { key: 'v', metaKey: true })).toBe(false)
    expect(count()).toBe(2)
    expect(fireEvent.keyDown(canvas, { key: 'd', ctrlKey: true, repeat: true })).toBe(false)
    expect(count()).toBe(2)
    fireEvent.keyDown(canvas, { key: 'd', ctrlKey: true })
    expect(count()).toBe(3)
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    expect(count()).toBe(2)
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(count()).toBe(3)
    await waitFor(() => {
      expect(server.state.drafts.get(P1)?.layout.items.map((item) => item.rotation)).toEqual([
        90, 0, 0,
      ])
    })
  })

  it('墙面灯箱图标与复制快捷键均等待选择安装面', async () => {
    const box: LayoutItem = {
      ...table,
      id: 'wall-box',
      function: 'signage',
      name: '灯箱',
      mount: 'wall',
      elevation: 1.4,
      cx: 3,
      cz: 0.04,
      w: 1.7,
      d: 0.08,
      h: 0.98,
    }
    server = fakeApi([designNode(S1, null), designNode(P1, S1, { layout: layout([box]) })], null)
    const { container } = renderWorkbench(`?node=${P1}`)
    await screen.findByRole('button', { name: '撤回' })
    fireEvent.click(screen.getByRole('button', { name: '平面' }))
    fireEvent.pointerDown(container.querySelector('.view-main [data-item-id="wall-box"]')!)
    const count = () => container.querySelectorAll('.view-main .plan-item').length
    const canvas = screen.getByLabelText(/平面画布/)
    for (const trigger of [
      () => fireEvent.click(screen.getByRole('button', { name: '复制同款' })),
      () => fireEvent.keyDown(canvas, { key: 'd', ctrlKey: true }),
      () => {
        fireEvent.keyDown(canvas, { key: 'c', ctrlKey: true })
        fireEvent.keyDown(canvas, { key: 'v', ctrlKey: true })
      },
    ]) {
      trigger()
      expect(screen.getByRole('button', { name: '取消放置' })).toBeTruthy()
      expect(count()).toBe(1)
      fireEvent.click(screen.getByRole('button', { name: '取消放置' }))
    }
  })

  it('starts with a blank space canvas and opens placement on confirmation', async () => {
    server = fakeApi([], null)
    renderWorkbench()

    expect(await screen.findByText('第一步：录入空间')).toBeTruthy()
    const canvas = await connectSpaceCanvas()
    expect(canvas.state.points).toEqual([])
    canvas.confirm({
      ...canvas.state,
      closed: true,
      points: [
        [0, 0],
        [8000, 0],
        [8000, 6000],
        [0, 6000],
      ],
      mainEdge: 2,
      openings: [null, null, { mode: 'full' }, null],
    })

    expect(await screen.findByRole('region', { name: '平面编辑' })).toBeTruthy()
    const post = server.calls.find((c) => c.method === 'POST')
    expect(post?.body).toMatchObject({
      parentId: null,
      kind: 'space',
      name: '空间 A',
      space: {
        boundary: [
          [0, 0],
          [8, 0],
          [8, 6],
          [0, 6],
        ],
        height: 3.2,
        entrances: [{ a: [8, 6], b: [0, 6], kind: 'main' }],
      },
    })
  })

  it.each([
    ['空间', S1, '边厅店'],
    ['方案', P1, '中岛店'],
    ['渲染', P2, '专区店'],
  ])('在%s阶段显示当前铺位形态并保存空间到当前节点', async (_stage, nodeId, shopLabel) => {
    server = fakeApi(
      [
        designNode(S1, null),
        designNode(P1, S1, {
          space: { ...rectangleSpace(8, 6, 3.2), shopType: 'island' },
          layout: layout([{ ...table, cx: 7.1 }]),
        }),
        designNode(P2, P1, {
          kind: 'render',
          siStyle: 'SI1.0',
          space: { ...rectangleSpace(8, 6, 3.2), shopType: 'zone' },
        }),
      ],
      null,
    )
    renderWorkbench(`?node=${nodeId}`)

    fireEvent.click(await screen.findByRole('tab', { name: '空间' }))
    const info = within(await screen.findByRole('tabpanel', { name: '空间' }))
    expect(await info.findByText('铺位形态')).toBeTruthy()
    expect(info.getByText(shopLabel)).toBeTruthy()
    fireEvent.click(await info.findByRole('button', { name: '修改空间' }))
    const canvas = await connectSpaceCanvas()
    expect(canvas.submitLabel).toBe('保存到当前节点')
    expect(canvas.state.points[1]).toEqual([8000, 0])
    canvas.confirm({
      ...canvas.state,
      shop: 'side_hall',
      height: 3500,
      points: [
        [0, 0],
        [9000, 0],
        [9000, 6000],
        [0, 6000],
      ],
    })

    await waitFor(() => expect(screen.queryByTitle('空间画布')).toBeNull())
    const updatedInfo = screen.getByRole('tabpanel', { name: '空间' })
    expect(updatedInfo.textContent).toContain('3500 mm')
    expect(within(updatedInfo).getByText('边厅店')).toBeTruthy()
    expect(server.state.nodes).toHaveLength(3)
    expect(server.calls.filter((call) => call.method === 'PATCH').map((call) => call.path)).toEqual(
      [`/api/v1/nodes/${nodeId}/space`],
    )
    if (nodeId === P1) expect(server.state.nodes[1]?.layout?.items[0]?.cx).toBe(8.1)
  })

  it('keeps all three generated plans under the space and opens one', async () => {
    server = fakeApi([designNode(S1, null, { name: '一层空间' })], null)
    renderWorkbench()

    fireEvent.click(await screen.findByRole('button', { name: '生成三个方案' }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: '打开此方案' })).toHaveLength(3),
    )
    const generate = server.calls.find((c) => c.path === '/api/v1/layouts/generate')
    expect(generate?.body).toMatchObject({ shopType: 'side_hall', siStyle: 'SI1.0' })
    const created = server.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/nodes'))
    expect(created.map((c) => c.body)).toMatchObject([
      { parentId: S1, kind: 'plan', strategy: 'max', name: '方案 A · 尽量多放' },
      { parentId: S1, kind: 'plan', strategy: 'area', name: '方案 B · 按面积推荐' },
      { parentId: S1, kind: 'plan', strategy: 'min', name: '方案 C · 尽量少放' },
    ])

    fireEvent.click(screen.getAllByRole('button', { name: '打开此方案' })[1] as HTMLElement)
    expect(await screen.findByRole('heading', { name: '方案 B · 按面积推荐' })).toBeTruthy()
    expect(screen.getByRole('region', { name: '方案阶段' })).toBeTruthy()
  })

  it('keeps another node editable and saves into its own draft', async () => {
    const draft: Draft = {
      projectId: PID,
      baseNodeId: P1,
      layout: layout([]),
      revision: 3,
      updatedAt: '2026-10-09T04:00:00.000Z',
    }
    server = fakeApi(
      [
        designNode(S1, null),
        designNode(P1, S1, { name: '方案 A' }),
        designNode(P2, S1, { name: '方案 B' }),
      ],
      draft,
    )
    const { container } = renderWorkbench(`?node=${P2}`)
    await screen.findByRole('button', { name: '撤回' })
    expect(screen.queryByRole('heading', { name: '当前节点只读' })).toBeNull()
    fireEvent.click(
      within(screen.getByRole('group', { name: '视图' })).getByRole('button', { name: '平面' }),
    )
    const item = container.querySelector('[data-item-id="island_table-1"]') as Element
    fireEvent.pointerDown(item)
    fireEvent.keyDown(screen.getByLabelText(/平面画布/), { key: 'ArrowRight', shiftKey: true })
    fireEvent.click(screen.getByRole('tab', { name: '历史' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '方案 A（有草稿）' }), { key: 'Enter' })
    await screen.findByRole('heading', { name: '方案 A' })
    expect(server.state.drafts.get(P1)).toEqual(draft)
    expect(server.state.drafts.get(P2)?.layout.items[0]?.cx).toBe(4.1)
    fireEvent.click(screen.getByRole('button', { name: '丢弃草稿' }))
    await waitFor(() => expect(server.state.drafts.has(P1)).toBe(false))
    expect(server.state.drafts.get(P2)?.layout.items[0]?.cx).toBe(4.1)
  })

  it.each(['', '&mode=placement'])(
    'copies a space with its layout and enters placement: %s',
    async (mode) => {
      const source = designNode(S1, null, {
        name: '空间 A',
        layout: layout([table]),
        siStyle: 'SI2.0',
      })
      server = fakeApi([source, designNode(P2, null, { name: '空间 A · v2', hidden: true })], null)
      renderWorkbench(`?node=${S1}${mode}`)
      fireEvent.click(await screen.findByRole('button', { name: '新建副本' }))
      await screen.findByRole('heading', { name: '空间 A · v3' })
      expect(server.state.nodes.at(-1)).toMatchObject({
        kind: 'space',
        parentId: null,
        sourceNodeId: S1,
        space: source.space,
        layout: source.layout,
        siStyle: 'SI2.0',
      })
      expect(server.state.nodes.find((node) => node.id === S1)).toEqual(source)
      const copy = screen.getByRole('button', { name: '新建副本' })
      const discard = screen.getByRole('button', { name: '丢弃草稿' })
      const advance = screen.getByRole('button', { name: '保存为方案' })
      expect(copy.parentElement).toBe(discard.parentElement)
      expect(advance.parentElement).not.toBe(copy.parentElement)
      expect(advance.parentElement?.className).toContain('single')
    },
  )

  it('keeps the space selected when copying fails', async () => {
    server = fakeApi([designNode(S1, null, { name: '空间 A' })], null, [], { failCreate: true })
    renderWorkbench(`?node=${S1}&mode=placement`)
    fireEvent.click(await screen.findByRole('button', { name: '新建副本' }))
    await screen.findByRole('alert')
    expect(screen.getByRole('heading', { name: '空间 A' })).toBeTruthy()
    expect(server.state.nodes).toHaveLength(1)
  })

  it('gives a copy the next plan letter and displays its source', async () => {
    server = fakeApi(
      [
        designNode(S1, null),
        designNode(P1, S1, { name: '方案 A' }),
        designNode(P2, S1, { name: '方案 B', hidden: true }),
      ],
      null,
    )
    renderWorkbench(`?node=${P1}`)
    fireEvent.click(await screen.findByRole('button', { name: '新建副本' }))
    await screen.findByRole('heading', { name: '方案 C' })
    const copy = server.state.nodes.at(-1)
    expect(copy).toMatchObject({ name: '方案 C', sourceNodeId: P1 })
    fireEvent.click(screen.getByRole('tab', { name: '历史' }))
    expect(screen.getByText('来源：方案 A')).toBeTruthy()
  })

  describe('空间 SI 切换', () => {
    const space = rectangleSpace(8, 6, 3.2)
    const partitionLayout: Layout = {
      ...layout([]),
      fixtures: [
        { id: 'partition-a', kind: 'hollow_partition', cx: 3, cz: 2, w: 2, d: 0.2, h: 2.4 },
      ],
    }
    const original = designNode(S1, null, {
      name: '门店空间',
      siStyle: 'SI1.0',
      space,
      layout: partitionLayout,
    })

    it('换版新建兄弟空间并保留隔板，原样往返复用两个节点', async () => {
      const server = fakeApi([original], null)
      renderWorkbench('?node=' + S1)
      await screen.findByRole('heading', { name: '门店空间' })
      fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))
      await screen.findByRole('heading', { name: '门店空间 · v2' }, { timeout: 5000 })
      expect(server.state.nodes[1]).toMatchObject({
        kind: 'space',
        parentId: null,
        sourceNodeId: S1,
        siStyle: 'SI2.0',
        space,
        layout: partitionLayout,
      })
      await screen.findByText(/已切换为 SI2.0，另存空间/)
      fireEvent.click(screen.getByRole('button', { name: 'SI1.0' }))
      await screen.findByRole('heading', { name: '门店空间' }, { timeout: 5000 })
      await screen.findByText(/已回到 SI1.0 的“门店空间”/)
      fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))
      await screen.findByRole('heading', { name: '门店空间 · v2' }, { timeout: 5000 })
      expect(server.state.nodes).toHaveLength(2)
    })

    it.each(['轮廓', '隔板'])('修改%s后换回旧版会另存兄弟空间', async (edited) => {
      const changedSpace = edited === '轮廓' ? rectangleSpace(9, 6, 3.2) : space
      const changedLayout =
        edited === '隔板' ? { ...partitionLayout, fixtures: [] } : partitionLayout
      const sibling = designNode(P1, null, {
        name: '门店空间 · v2',
        kind: 'space',
        sourceNodeId: S1,
        siStyle: 'SI2.0',
        space: changedSpace,
        layout: partitionLayout,
      })
      const draft: Draft | null =
        edited === '隔板'
          ? {
              projectId: PID,
              baseNodeId: P1,
              layout: changedLayout,
              revision: 1,
              updatedAt: '2026-10-09T04:00:00.000Z',
            }
          : null
      const server = fakeApi([original, sibling], draft)
      renderWorkbench('?node=' + P1 + '&mode=placement')
      await screen.findByRole('heading', { name: '门店空间 · v2' })
      fireEvent.click(screen.getByRole('button', { name: 'SI1.0' }))
      await screen.findByRole('heading', { name: '门店空间 · v3' }, { timeout: 5000 })
      expect(server.state.nodes[2]).toMatchObject({
        kind: 'space',
        parentId: null,
        sourceNodeId: P1,
        siStyle: 'SI1.0',
        space: changedSpace,
        layout: changedLayout,
      })
      expect(server.state.nodes[0]).toEqual(original)
    })
  })

  it('switching SI saves a copy of the plan with its props swapped and keeps the original', async () => {
    const cabinet: LayoutItem = {
      ...table,
      id: 'c1',
      assetId: 'asset-2595882',
      function: 'accessory_cabinet',
      name: 'SI1.0 1.2米配件柜',
      cx: 2,
      cz: 0.225,
      w: 1.2,
      d: 0.45,
      h: 2.4,
      placeholder: false,
    }
    server = fakeApi(
      [designNode(S1, null), designNode(P1, S1, { name: '方案 A', layout: layout([cabinet]) })],
      null,
      [
        catalogAsset('asset-2595882', 'SI1.0', 1.2, 0.45, '+Z'),
        catalogAsset('asset-34327615', 'SI2.0', 1.2, 0.54, '+Z'),
      ],
    )
    renderWorkbench(`?node=${P1}`)

    await screen.findByRole('button', { name: '撤回' })
    fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))

    expect(
      await screen.findByRole('heading', { name: '方案 A · SI2.0' }, { timeout: 5000 }),
    ).toBeTruthy()
    expect(server.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ siStyle: 'SI2.0' })
    const copy = server.calls.find((c) => c.method === 'POST' && c.path.endsWith('/nodes'))
    expect(copy?.body).toMatchObject({
      parentId: S1,
      kind: 'plan',
      name: '方案 A · SI2.0',
      sourceNodeId: P1,
    })
    const swapped = (copy?.body as { layout: Layout }).layout.items[0]
    // The deeper SI2.0 cabinet keeps its back where the old one was.
    expect(swapped).toMatchObject({ assetId: 'asset-34327615', cx: 2, cz: 0.27, d: 0.54 })
    expect(screen.getByText(/换了 1 件道具，原节点保留/)).toBeTruthy()
    expect(server.state.nodes.find((n) => n.id === P1)?.layout?.items[0]?.assetId).toBe(
      'asset-2595882',
    )
  })

  describe('each step keeps its own SI style', () => {
    const cabinet: LayoutItem = {
      ...table,
      id: 'c1',
      assetId: 'asset-2595882',
      function: 'accessory_cabinet',
      name: 'SI1.0 1.2米配件柜',
      cx: 2,
      cz: 0.225,
      w: 1.2,
      d: 0.45,
      h: 2.4,
      placeholder: false,
    }
    const assets = [
      catalogAsset('asset-2595882', 'SI1.0', 1.2, 0.45, '+Z'),
      catalogAsset('asset-34327615', 'SI2.0', 1.2, 0.54, '+Z'),
    ]
    const pressed = () =>
      within(screen.getByRole('group', { name: 'SI 风格' }))
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.textContent)
    const posts = () => server.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/nodes'))

    it('shows the original in its own style after a switch, and goes back to it from an untouched copy', async () => {
      server = fakeApi(
        [designNode(S1, null), designNode(P1, S1, { name: '方案 A', layout: layout([cabinet]) })],
        null,
        assets,
      )
      renderWorkbench(`?node=${P1}`)
      await screen.findByRole('button', { name: '撤回' })
      expect(pressed()).toEqual(['SI1.0'])

      fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))
      expect(
        await screen.findByRole('heading', { name: '方案 A · SI2.0' }, { timeout: 5000 }),
      ).toBeTruthy()
      expect(posts()[0]?.body).toMatchObject({ name: '方案 A · SI2.0', siStyle: 'SI2.0' })
      await waitFor(() => expect(pressed()).toEqual(['SI2.0']))

      // The bug: clicking back on A showed it in SI2.0.
      fireEvent.click(screen.getByRole('tab', { name: '历史' }))
      fireEvent.keyDown(screen.getByRole('button', { name: '方案 A' }), { key: 'Enter' })
      await screen.findByRole('heading', { name: '方案 A' }, { timeout: 5000 })
      await waitFor(() => expect(pressed()).toEqual(['SI1.0']))

      // On A again: its untouched SI2.0 copy is already there, so no second copy.
      fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))
      expect(
        await screen.findByRole('heading', { name: '方案 A · SI2.0' }, { timeout: 5000 }),
      ).toBeTruthy()
      expect(posts()).toHaveLength(1)

      // On the untouched copy: back to A, the copy stays.
      await waitFor(() => expect(pressed()).toEqual(['SI2.0']))
      fireEvent.click(screen.getByRole('button', { name: 'SI1.0' }))
      expect(await screen.findByRole('heading', { name: '方案 A' }, { timeout: 5000 })).toBeTruthy()
      expect(await screen.findByText(/已回到 SI1.0 的“方案 A”/)).toBeTruthy()
      expect(posts()).toHaveLength(1)
      expect(screen.getByRole('button', { name: '方案 A · SI2.0' })).toBeTruthy()
    })

    it('switches a copy changed since its switch into a new sibling of the other style', async () => {
      const B = '55555555-5555-4555-8555-555555555555'
      const moved: LayoutItem = { ...cabinet, assetId: 'asset-34327615', cx: 4, cz: 0.27, d: 0.54 }
      server = fakeApi(
        [
          designNode(S1, null),
          designNode(P1, S1, { name: '方案 A', layout: layout([cabinet]) }),
          designNode(B, S1, {
            name: '方案 A · SI2.0',
            siStyle: 'SI2.0',
            layout: layout([moved]),
          }),
        ],
        null,
        assets,
      )
      renderWorkbench(`?node=${B}`)
      await screen.findByRole('button', { name: '撤回' })
      await waitFor(() => expect(pressed()).toEqual(['SI2.0']))

      fireEvent.click(screen.getByRole('button', { name: 'SI1.0' }))
      expect(
        await screen.findByRole('heading', { name: '方案 A · SI1.0' }, { timeout: 5000 }),
      ).toBeTruthy()
      const c = posts()[0]?.body as { siStyle: string; parentId: string; layout: Layout }
      expect(c).toMatchObject({ siStyle: 'SI1.0', parentId: S1 })
      // Made from B as changed: the cabinet stays where it was moved to.
      expect(c.layout.items[0]).toMatchObject({ assetId: 'asset-2595882', cx: 4 })
    })

    it('keeps the edits of the original step when switching from its draft', async () => {
      const edited: LayoutItem = { ...cabinet, cx: 3 }
      const draft: Draft = {
        projectId: PID,
        baseNodeId: P1,
        layout: layout([edited]),
        revision: 2,
        updatedAt: '2026-10-19T04:00:00.000Z',
      }
      server = fakeApi(
        [designNode(S1, null), designNode(P1, S1, { name: '方案 A', layout: layout([cabinet]) })],
        draft,
        assets,
      )
      renderWorkbench(`?node=${P1}`)
      await screen.findByRole('button', { name: '撤回' })

      fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))
      expect(
        await screen.findByRole('heading', { name: '方案 A · SI2.0' }, { timeout: 5000 }),
      ).toBeTruthy()
      // The switched copy is made from the edited layout…
      const created = posts()[0]?.body as { layout: Layout }
      expect(created.layout.items[0]).toMatchObject({ cx: 3 })
      // …and the edits stay on the original step as its draft (not dropped, not lost).
      expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false)
      expect(server.state.drafts.get(P1)?.layout).toEqual(draft.layout)

      // The original step is marked as carrying the draft; clicking it opens the edits again.
      fireEvent.click(screen.getByRole('tab', { name: '历史' }))
      fireEvent.keyDown(screen.getByRole('button', { name: '方案 A（有草稿）' }), { key: 'Enter' })
      await screen.findByRole('heading', { name: '方案 A' }, { timeout: 5000 })
      expect(await screen.findByRole('button', { name: '撤回' })).toBeTruthy()
    })

    it('says the switch failed when the server refuses the new step', async () => {
      server = fakeApi(
        [designNode(S1, null), designNode(P1, S1, { name: '方案 A', layout: layout([cabinet]) })],
        null,
        assets,
        { failCreate: true },
      )
      renderWorkbench(`?node=${P1}`)
      await screen.findByRole('button', { name: '撤回' })

      fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))
      expect(
        await screen.findByText(/切换失败：进入三维效果前须先解决越界、重叠等问题，没有新建节点/),
      ).toBeTruthy()
      // Nothing was created, and the project's default style did not change either.
      expect(server.calls.some((c) => c.method === 'PATCH')).toBe(false)
      expect(screen.queryByRole('heading', { name: '方案 A · SI2.0' })).toBeNull()
    })

    it('copies a legacy 3D node into the plan stage when switching SI', async () => {
      const W = '66666666-6666-4666-8666-666666666666'
      server = fakeApi(
        [
          designNode(S1, null),
          designNode(P1, S1, { name: '方案 A' }),
          designNode(W, P1, {
            kind: 'white',
            name: '三维效果',
            siStyle: 'SI1.0',
            layout: layout([cabinet]),
          }),
        ],
        null,
        assets,
      )
      renderWorkbench(`?node=${W}`)
      await screen.findByRole('heading', { name: '三维效果' })

      fireEvent.click(screen.getByRole('button', { name: 'SI2.0' }))
      await waitFor(() => expect(posts()).toHaveLength(1))
      const created = posts()[0]?.body as { kind: string; allowLayoutErrors?: boolean }
      expect(created).toMatchObject({ kind: 'plan', parentId: S1, sourceNodeId: W })
      expect(screen.queryByText(/切换失败/)).toBeNull()
    })
  })

  it('keeps plan or 3D when moving to another plan of the same space', async () => {
    server = fakeApi(
      [
        designNode(S1, null),
        designNode(P1, S1, { name: '方案 A' }),
        designNode(P2, S1, { name: '方案 B' }),
      ],
      null,
    )
    renderWorkbench(`?node=${P1}`)

    await screen.findByRole('heading', { name: '方案 A' }, { timeout: 5000 })
    const views = screen.getByRole('group', { name: '视图' })
    fireEvent.click(within(views).getByRole('button', { name: '三维' }))
    fireEvent.click(screen.getByRole('tab', { name: '历史' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '方案 B' }), { key: 'Enter' })

    await screen.findByRole('heading', { name: '方案 B' })
    const next = screen.getByRole('group', { name: '视图' })
    expect(within(next).getByRole('button', { name: '三维' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it.each([false, true])(
    '工具栏修改空间先保存草稿，保存失败=%s 时保护当前编辑',
    async (failDraftSave) => {
      server = fakeApi([designNode(S1, null), designNode(P1, S1, { name: '方案 A' })], null, [], {
        failDraftSave,
      })
      const { container } = renderWorkbench('?node=' + P1)
      await screen.findByRole('heading', { name: '方案 A' })
      fireEvent.click(screen.getByRole('button', { name: '平面' }))
      fireEvent.pointerDown(container.querySelector('.view-main [data-item-id="island_table-1"]')!)
      fireEvent.keyDown(screen.getByLabelText(/平面画布/), { key: 'ArrowRight' })
      fireEvent.click(
        within(screen.getByRole('group', { name: '墙面与隔板' })).getByRole('button', {
          name: '修改空间',
        }),
      )
      if (failDraftSave) {
        await waitFor(() => expect(container.querySelector('.save-state.error')).toBeTruthy())
        expect(screen.queryByTitle('空间画布')).toBeNull()
        expect(screen.getByRole('heading', { name: '方案 A' })).toBeTruthy()
      } else {
        const canvas = await connectSpaceCanvas()
        expect(canvas.submitLabel).toBe('保存到当前节点')
        expect(server.state.drafts.get(P1)?.layout.items[0]?.cx).toBeCloseTo(4.01)
      }
    },
  )

  it('offers space information and partition drawing without any model controls', async () => {
    server = fakeApi([designNode(S1, null, { name: '空间 A', layout: layout([table]) })], null)
    const { container } = renderWorkbench('?node=' + S1)
    const tabs = () =>
      within(screen.getByRole('tablist', { name: '左栏' }))
        .getAllByRole('tab')
        .map((tab) => tab.textContent)
    const editFixtures = await screen.findByRole('button', { name: '编辑空心隔板' })
    expect(tabs()).toEqual(['历史', '空间', '模型', '视角'])
    fireEvent.click(editFixtures)
    expect(tabs()).toEqual(['历史', '空间', '模型', '视角'])
    const actions = screen.getByRole('group', { name: '墙面与隔板' })
    expect(
      within(actions)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['修改空间', '修改墙面'])
    const editPartition = within(actions).getByRole('button', { name: '修改墙面' })
    fireEvent.click(editPartition)
    expect(editPartition.getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(screen.getByLabelText(/平面画布/), { key: 'Escape' })
    expect(editPartition.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('.model-picker')).toBeNull()
    const item = container.querySelector('[data-item-id="island_table-1"]') as Element
    expect(item).toBeTruthy()
    fireEvent.pointerDown(item)
    fireEvent.keyDown(screen.getByLabelText(/平面画布/), { key: 'Delete' })
    expect(container.querySelector('[data-item-id="island_table-1"]')).toBe(item)
    fireEvent.click(screen.getByRole('tab', { name: '空间' }))
    expect(
      within(screen.getByRole('region', { name: '墙面基层' })).getByRole('button', {
        name: '修改墙面',
      }),
    ).toBeTruthy()
  })

  it('puts history, models and space info in left tabs, opening the models in the plan stage', async () => {
    server = fakeApi([designNode(S1, null), designNode(P1, S1, { name: '方案 A' })], null)
    renderWorkbench(`?node=${P1}`)

    await screen.findByRole('heading', { name: '方案 A' }, { timeout: 5000 })
    const tab = (name: string) => screen.getByRole('tab', { name })
    expect(tab('模型').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: '历史' })).toBeTruthy()
    // The history tab is hidden, not unmounted.
    expect(screen.queryByRole('button', { name: '方案 A' })).toBeNull()
    fireEvent.click(tab('历史'))
    expect(screen.getByRole('button', { name: '方案 A' })).toBeTruthy()
    fireEvent.click(tab('空间'))
    expect(screen.getByText('创建时间')).toBeTruthy()
    expect(screen.getByRole('group', { name: 'SI 风格' })).toBeTruthy()
  })

  it('returns from the render models tab to the associated editable plan', async () => {
    server = fakeApi(
      [
        designNode(S1, null),
        designNode(P1, S1, { name: '方案 A' }),
        designNode(P2, P1, { kind: 'render', name: '渲染 A' }),
      ],
      null,
    )
    renderWorkbench('?node=' + P2)
    await screen.findByRole('region', { name: '渲染' })
    fireEvent.click(screen.getByRole('tab', { name: '模型' }))
    expect(screen.queryByRole('region', { name: '添加模型' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回方案添加模型' }))
    await screen.findByRole('heading', { name: '方案 A' })
    expect(screen.getByRole('region', { name: '添加模型' })).toBeTruthy()
  })

  it('keeps legacy 3D views available in the plan editor', async () => {
    server = fakeApi(
      [
        designNode(S1, null),
        designNode(P1, S1, { name: '方案 A' }),
        designNode(P2, P1, { kind: 'white', name: '三维效果' }),
      ],
      null,
    )
    const { container } = renderWorkbench(`?node=${P2}`)
    await screen.findByRole('heading', { name: '三维效果' })
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      '历史',
      '空间',
      '模型',
      '视角',
    ])
    expect(screen.getByRole('tab', { name: '模型' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('region', { name: '视角' })).toBeNull()
    expect(container.querySelectorAll('.camera-panel')).toHaveLength(1)
    expect(container.querySelector('.wb-right .camera-panel')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: '视角' }))
    const panel = screen.getByRole('region', { name: '视角' })
    await within(panel).findByRole('button', { name: '查看视角 正面鸟瞰' })
    fireEvent.click(screen.getByRole('tab', { name: '空间' }))
    expect(screen.queryByRole('region', { name: '视角' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: '视角' }))
    expect(screen.getByRole('region', { name: '视角' })).toBe(panel)

    fireEvent.click(screen.getByRole('tab', { name: '历史' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '方案 A' }), { key: 'Enter' })
    await screen.findByRole('heading', { name: '方案 A' }, { timeout: 5000 })
    expect(screen.getByRole('tab', { name: '视角' })).toBeTruthy()
  })

  it('renders directly from a plan, persisting a pending edit on the source first', async () => {
    server = fakeApi([designNode(S1, null), designNode(P1, S1, { name: '方案 A' })], null)
    const { container } = renderWorkbench(`?node=${P1}`)

    await screen.findByRole('button', { name: '撤回' })
    const views = screen.getByRole('group', { name: '视图' })
    expect(within(views).getByRole('button', { name: '三维' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.queryByRole('button', { name: '白模' })).toBeNull()
    fireEvent.click(within(views).getByRole('button', { name: '平面' }))
    const item = container.querySelector('[data-item-id="island_table-1"]') as Element
    fireEvent.pointerDown(item)
    fireEvent.keyDown(screen.getByLabelText(/平面画布/), { key: 'ArrowRight', shiftKey: true })
    fireEvent.click(screen.getByRole('button', { name: '开始渲染' }))

    await waitFor(() =>
      expect(server.state.nodes.some((node) => node.kind === 'render')).toBe(true),
    )
    const saves = server.calls.filter((c) => c.method === 'PUT' || c.method === 'POST')
    expect(saves[0]).toMatchObject({ method: 'PUT', body: { baseNodeId: P1 } })
    expect(saves[1]).toMatchObject({ method: 'POST', body: { parentId: P1, kind: 'render' } })
    expect(server.state.nodes.find((node) => node.kind === 'render')?.layout?.items[0]?.cx).toBe(
      4.1,
    )
    expect(server.state.drafts.get(P1)?.layout.items[0]?.cx).toBe(4.1)
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false)
  })
})

describe('left facade entry', () => {
  async function openFromLeft() {
    fireEvent.click(await screen.findByRole('tab', { name: '空间' }))
    fireEvent.click(await screen.findByRole('button', { name: '设置门头' }))
    return screen.findByRole('region', { name: '门头' })
  }
  it('creates a facade preview from the left entry in a new space without opening the large editor or saving', async () => {
    server = fakeApi([designNode(S1, null)], null)
    const original = structuredClone(server.state.nodes)
    renderWorkbench(`?node=${S1}`)
    const card = await openFromLeft()
    expect(within(card).getByLabelText('门头形态')).toBeTruthy()
    expect(within(card).queryByLabelText('门头总宽')).toBeNull()
    expect(within(card).queryByLabelText('所在边')).toBeNull()
    expect(within(card).queryByLabelText('沿边起点')).toBeNull()
    expect(within(card).queryByLabelText(/门店等级/)).toBeNull()
    expect(within(card).queryByRole('button', { name: '更多门头设置' })).toBeNull()
    expect(within(card).getByRole('button', { name: '创建门头' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '门头设置' })).toBeNull()
    expect(document.querySelector('.wb-center svg.plan')).toBeTruthy()
    expect(server.state.nodes).toEqual(original)
    fireEvent.click(within(card).getByRole('button', { name: '取消选中门头' }))
    expect(screen.queryByRole('region', { name: '门头' })).toBeNull()
    expect(server.state.nodes).toEqual(original)
  })
  it('saves first-time creation from the plan sidebar and reopens the stored values', async () => {
    server = fakeApi([designNode(S1, null), designNode(P1, S1)], null)
    renderWorkbench(`?node=${P1}`)
    let card = await openFromLeft()
    const height = within(card).getByLabelText('门楣面高')
    fireEvent.change(height, { target: { value: '550' } })
    height.focus()
    fireEvent.keyDown(height, { key: 'Enter' })
    expect(server.calls.some((call) => call.method === 'PATCH')).toBe(false)
    fireEvent.click(within(card).getByRole('button', { name: '创建门头' }))
    await waitFor(() =>
      expect(server.state.nodes.find((n) => n.id === P1)?.space?.facade).toBeTruthy(),
    )
    expect(server.state.nodes.find((n) => n.id === S1)?.space?.facade).toBeUndefined()
    await waitFor(() => expect(within(card).getByRole('status').textContent).toBe('已保存'))
    fireEvent.click(within(card).getByRole('button', { name: '取消选中门头' }))
    card = await openFromLeft()
    expect(within(card).getByLabelText<HTMLInputElement>('门楣面高').value).toBe('550')
    expect(screen.queryByRole('region', { name: '门头设置' })).toBeNull()
  })
  it('keeps a failed initial facade draft editable without overwriting the saved space', async () => {
    const options = { failSpaceSave: true }
    server = fakeApi([designNode(S1, null), designNode(P1, S1)], null, [], options)
    const original = structuredClone(server.state.nodes)
    renderWorkbench(`?node=${P1}`)
    const card = await openFromLeft()
    fireEvent.click(within(card).getByRole('button', { name: '创建门头' }))
    expect(await within(card).findByRole('alert')).toBeTruthy()
    expect(server.state.nodes).toEqual(original)
    expect(within(card).getByLabelText('入口净宽')).toBeTruthy()
    expect(within(card).getByRole('status').textContent).toBe('保存失败')
    options.failSpaceSave = false
    fireEvent.click(within(card).getByRole('button', { name: '重试保存' }))
    await waitFor(() => expect(within(card).getByRole('status').textContent).toBe('已保存'))
    expect(server.state.nodes.find((node) => node.id === P1)?.space?.facade).toBeTruthy()
  })
  it('serializes valid commits through a node switch, keeping the latest linked dimensions', async () => {
    const room = rectangleSpace(8, 6, 3.2)
    const facade = {
      a: [0, 6] as [number, number],
      b: [8, 6] as [number, number],
      openingWidth: 7,
      clearHeight: 2.5,
      fasciaHeight: 0.7,
      screenInset: 0.05,
      si1: { grade: 'A1' as const },
    }
    let release!: () => void
    const first = new Promise<void>((resolve) => {
      release = resolve
    })
    const beforeSpaceSave = vi.fn().mockImplementationOnce(() => first)
    server = fakeApi(
      [
        designNode(S1, null),
        designNode(P1, S1, { space: { ...room, facade } }),
        designNode(P2, S1, { name: '另一个方案' }),
      ],
      null,
      [],
      { beforeSpaceSave },
    )
    const { router } = renderWorkbench(`?node=${P1}`)
    const card = await openFromLeft()
    const field = (label: string) => within(card).getByLabelText<HTMLInputElement>(label)
    function commit(label: string, value: string) {
      const input = field(label)
      fireEvent.change(input, { target: { value } })
      input.focus()
      fireEvent.keyDown(input, { key: 'Enter' })
    }
    commit('门楣面高', '3150')
    expect(await within(card).findByRole('alert')).toBeTruthy()
    expect(server.calls.some((call) => call.method === 'PATCH')).toBe(false)
    expect(field('门楣面高').value).toBe('700')
    commit('门楣面高', '800')
    await waitFor(() => expect(beforeSpaceSave).toHaveBeenCalledTimes(1))
    expect(field('通行净高').value).toBe('2400')
    commit('通行净高', '2300')
    commit('通行净高', '2250')
    expect(field('门楣面高').value).toBe('950')
    expect(beforeSpaceSave).toHaveBeenCalledTimes(1)
    await act(async () => {
      await router.navigate(`/projects/${PID}?node=${P2}`)
    })
    expect(router.state.location.search).toBe(`?node=${P1}`)
    await act(async () => {
      release()
    })
    await waitFor(() => expect(router.state.location.search).toBe(`?node=${P2}`))
    const writes = server.calls.filter((call) => call.method === 'PATCH')
    expect(writes.map((call) => call.path)).toEqual([
      `/api/v1/nodes/${P1}/space`,
      `/api/v1/nodes/${P1}/space`,
    ])
    expect(writes[1]?.body).toMatchObject({
      previousSpace: { facade: { clearHeight: 2.4, fasciaHeight: 0.8 } },
      space: { facade: { ...facade, clearHeight: 2.25, fasciaHeight: 0.95 } },
    })
    expect(server.state.nodes.find((node) => node.id === P2)?.space).toBeNull()
  })

  it('keeps the existing full-settings entry available in the render stage', async () => {
    server = fakeApi(
      [designNode(S1, null), designNode(P1, S1), designNode(P2, P1, { kind: 'render' })],
      null,
    )
    renderWorkbench(`?node=${P2}`)
    fireEvent.click(await screen.findByRole('tab', { name: '空间' }))
    const entry = await screen.findByRole('button', { name: '设置门头' })
    expect(entry.hasAttribute('disabled')).toBe(false)
    fireEvent.click(entry)
    expect(await screen.findByRole('region', { name: '门头设置' })).toBeTruthy()
  })
})
