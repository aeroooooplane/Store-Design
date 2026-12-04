import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { eq } from 'drizzle-orm'
import { schema } from '@store/database'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type {
  Delivery,
  DisplayExport,
  DisplayRulesView,
  DisplayTask,
  DisplayTaskList,
  NodeDisplay,
} from '@store/shared'
import { importDisplayRules } from '../src/modules/displays/importer.ts'
import { api, createNode, placeholderLayout, renderChain } from './fixtures.ts'
import { createTestApp, png } from './helpers.ts'
import type { TestApp } from './helpers.ts'

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures')
let RESOURCE: string
let t: TestApp
let dir: string

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'store-displays-'))
  RESOURCE = path.join(dir, 'resources')
  await cp(FIXTURES, RESOURCE, { recursive: true })
  const manifest = JSON.parse(
    await readFile(
      new URL('../../../docs/evidence/inner-series-20261123.json', import.meta.url),
      'utf8',
    ),
  ) as { files: { path: string }[] }
  for (const file of manifest.files) {
    const target = path.join(RESOURCE, file.path)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, png(80, 60))
  }
  t = await createTestApp({
    STORAGE_ROOT: path.join(dir, 'files'),
    ARCHIVE_ROOT: path.join(dir, 'archive'),
    RESOURCE_ROOT: RESOURCE,
  })
  const report = await importDisplayRules(t.database.db, {
    storage: path.join(dir, 'files'),
    resource: RESOURCE,
  })
  expect(report.status).toBe('imported')
})

afterAll(async () => {
  await t.close()
  await rm(dir, { recursive: true, force: true })
})

const inject = api(() => t)
const ifMatch = (revision: number) => ({ 'if-match': `"${revision}"` })

async function download(link: { url: string }) {
  const response = await t.app.inject({ method: 'GET', url: link.url })
  expect(response.statusCode).toBe(200)
  return response
}

describe('display rules', () => {
  it('serves the rules in force with photo links', async () => {
    const view = (await inject('GET', '/display-rules/current')).json<DisplayRulesView>()
    expect(view.version).toBe('2026-10-13')
    expect(view.photos.length).toBeGreaterThan(50)
    const photo = view.photos[0]
    if (photo) await download(photo)
  })
})

describe('display tasks (uploaded plan and render)', () => {
  it('stores the pictures, keeps the tables placed by hand and exports the PPT and checklist', async () => {
    const created = await inject('POST', '/display-tasks', {
      name: '武汉荟聚边厅专卖店',
      market: 'domestic',
      siStyle: 'SI2.0',
    })
    expect(created.statusCode).toBe(201)
    let task = created.json<DisplayTask>()
    expect(task.plan).toBeNull()

    const put = (which: 'plan' | 'render', revision: number, data: Buffer) =>
      t.app.inject({
        method: 'PUT',
        url: `/api/v1/display-tasks/${task.id}/${which}?originalName=${encodeURIComponent(`${which}.png`)}&page=3`,
        headers: { 'content-type': 'image/png', ...ifMatch(revision) },
        payload: data,
      })
    let response = await put('plan', task.revision, png(400, 300, 230))
    expect(response.statusCode).toBe(200)
    task = response.json<DisplayTask>()
    expect(task.plan).toMatchObject({ width: 400, height: 300, page: 3, originalName: 'plan.png' })
    response = await put('render', task.revision, png(300, 200, 120))
    task = response.json<DisplayTask>()
    expect(task.render).toMatchObject({ width: 300, height: 200 })
    // A stale revision is refused.
    expect((await put('render', 1, png(300, 200))).statusCode).toBe(409)

    // No vector content and no model: nothing found, the notes say what to do.
    response = await t.app.inject({
      method: 'POST',
      url: `/api/v1/display-tasks/${task.id}/detect`,
      headers: ifMatch(task.revision),
      payload: { useModel: false },
    })
    expect(response.statusCode).toBe(200)
    task = response.json<DisplayTask>()
    expect(task.state.tables).toEqual([])
    expect(task.state.detection?.method).toBe('manual')

    // The user places three portrait tables and one side table, and labels them on the render.
    const table = (id: string, x: number, y: number, kind: 'island' | 'side' = 'island') => ({
      id,
      kind,
      x,
      y,
      w: 0.05,
      h: 0.12,
      render: { x: x * 0.8, y: 0.6 },
      label: null,
    })
    response = await t.app.inject({
      method: 'PATCH',
      url: `/api/v1/display-tasks/${task.id}`,
      headers: ifMatch(task.revision),
      payload: {
        state: {
          ...task.state,
          entrance: 'bottom',
          tables: [
            table('c', 0.5, 0.3),
            table('a', 0.4, 0.6),
            table('b', 0.6, 0.6),
            table('s', 0.1, 0.5, 'side'),
          ],
          edits: {
            orientation: null,
            landscapeEnd: 'left',
            slots: { a: { L1: 'X6' } },
            modules: {},
          },
        },
      },
    })
    expect(response.statusCode).toBe(200)
    task = response.json<DisplayTask>()

    const exported = await inject('POST', `/display-tasks/${task.id}/export`)
    expect(exported.statusCode).toBe(201)
    const files = exported.json<DisplayExport>()
    expect(files.pptx.name).toBe('影石武汉荟聚边厅专卖店展陈方案.pptx')
    expect(files.xlsx.name).toBe('影石武汉荟聚边厅专卖店展陈清单.xlsx')
    const pptx = await download(files.pptx)
    expect(pptx.headers['content-type']).toContain('presentationml')
    const slides = Object.keys(unzipSync(new Uint8Array(pptx.rawPayload))).filter((n) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(n),
    )
    // Cover, overview, three islands, one side table, counts.
    expect(slides).toHaveLength(11)
    await download(files.xlsx)

    const again = (await inject('GET', `/display-tasks/${task.id}`)).json<DisplayTask>()
    expect(again.exports).toHaveLength(1)
    const list = (await inject('GET', '/display-tasks')).json<DisplayTaskList>()
    expect(list.find((l) => l.id === task.id)).toMatchObject({ tables: 4, exported: true })

    expect((await inject('DELETE', `/display-tasks/${task.id}`)).statusCode).toBe(204)
    expect((await inject('GET', `/display-tasks/${task.id}`)).statusCode).toBe(404)
  })
})

describe('display of a render node', () => {
  /** A render node whose views all have a material image. */
  async function renderedNode(name: string) {
    const chain = await renderChain(t, { projectName: name })
    for (const [i, camera] of chain.cameras.entries()) {
      const response = await t.app.inject({
        method: 'PUT',
        url: `/api/v1/nodes/${chain.render.id}/renders/${camera.id}/material`,
        headers: { 'content-type': 'image/png' },
        payload: png(150, 100, 40 + i * 20),
      })
      expect(response.statusCode).toBe(201)
    }
    return chain
  }
  const exportBody = {
    planPng: png(400, 300, 250).toString('base64'),
    planViewBox: [-1, -1, 10, 8],
  }

  it('numbers the tables from the layout, finds them on the views and keeps the edits', async () => {
    const { render } = await renderedNode('展陈节点店')
    let display = (await inject('GET', `/nodes/${render.id}/display`)).json<NodeDisplay>()
    expect(display.revision).toBe(0)
    expect(display.tables).toHaveLength(1)
    const [table] = display.tables
    // One island table is not a standard count: laid out as 2-1 and marked 单店单议.
    expect(table).toMatchObject({ label: '1-1', kind: 'island', seat: '2-1', custom: true })
    // The 1.8 m side runs along the entrance edge (z = 6): landscape.
    expect(table?.orientation).toBe('landscape')
    const seen = display.views.filter((v) => v.marks['1-1'])
    expect(seen.length).toBeGreaterThan(0)
    expect(display.views.every((v) => v.imageUrl)).toBe(true)
    expect(display.tableViews['1-1']).toBeTruthy()
    expect(display.overviewCameraId).toBeTruthy()

    const saved = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/nodes/${render.id}/display`,
      payload: {
        edits: { orientation: 'portrait', landscapeEnd: 'right', slots: {}, modules: {} },
      },
    })
    expect(saved.statusCode).toBe(200)
    display = saved.json<NodeDisplay>()
    expect(display.revision).toBe(1)
    expect(display.tables[0]?.orientation).toBe('portrait')
    // A second save must name the revision.
    const stale = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/nodes/${render.id}/display`,
      headers: ifMatch(5),
      payload: { edits: display.edits },
    })
    expect(stale.statusCode).toBe(409)

    const exported = await inject('POST', `/nodes/${render.id}/display/export`, exportBody)
    expect(exported.statusCode).toBe(201)
    const ppt = await download(exported.json<DisplayExport>().pptx)
    expect(display.tables[0]?.center).toBe('acrylic')
    expectAcrylicDeck(new Uint8Array(ppt.rawPayload))
    display = (await inject('GET', `/nodes/${render.id}/display`)).json<NodeDisplay>()
    expect(display.exports).toHaveLength(1)
  })

  it('adds the PPT and the checklist to a delivery when asked', async () => {
    const { render } = await renderedNode('展陈交付店')
    const plain = (
      await inject('POST', `/nodes/${render.id}/deliveries`, { planPng: exportBody.planPng })
    ).json<Delivery>()
    expect(plain.displayPpt).toBeNull()
    const response = await inject('POST', `/nodes/${render.id}/deliveries`, {
      planPng: exportBody.planPng,
      display: exportBody,
    })
    expect(response.statusCode).toBe(201)
    const delivery = response.json<Delivery>()
    expect(delivery.displayPpt?.name).toBe('影石展陈交付店展陈方案.pptx')
    const zip = await download(delivery.zip)
    const entries = Object.keys(unzipSync(new Uint8Array(zip.rawPayload)))
    const ppt = unzipSync(new Uint8Array(zip.rawPayload))[
      `${delivery.folderName}/影石展陈交付店展陈方案.pptx`
    ]
    expect(ppt).toBeDefined()
    expectAcrylicDeck(ppt!)
    const root = `${delivery.folderName}/`
    expect(entries).toContain(`${root}影石展陈交付店展陈方案.pptx`)
    expect(entries).toContain(`${root}04_展陈方案/影石展陈交付店展陈清单.xlsx`)
    expect(entries).toContain(`${root}04_展陈方案/展陈平面.png`)
  })
})

function expectAcrylicDeck(data: Uint8Array) {
  const slides = Object.entries(unzipSync(data))
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map(([, bytes]) => new TextDecoder().decode(bytes))
    .join('')
  expect(slides).toContain('亚克力板')
  expect(slides).not.toContain('内嵌托盘数量明细')
  expect(innerPictureCounts(data)).toEqual([])
}

function innerPictureCounts(data: Uint8Array) {
  return Object.entries(unzipSync(data))
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map(([, bytes]) => new TextDecoder().decode(bytes))
    .filter((xml) => xml.includes('内嵌托盘配图'))
    .map((xml) => [...xml.matchAll(/<a:blip\s/g)].length)
}

describe('新版SI托盘配置的保存与重载', () => {
  it('保存讨论稿选择后重新读取并导出，规则版本、SI和模块保持一致', async () => {
    const root = path.join(dir, 'catalog-resource')
    await mkdir(path.join(root, '10_产品与陈列'), { recursive: true })
    await copyFile(
      new URL('./fixtures/display/展陈规则.xlsx', import.meta.url),
      path.join(root, '10_产品与陈列/展陈规则.xlsx'),
    )
    const report = await importDisplayRules(t.database.db, {
      storage: path.join(dir, 'files'),
      resource: root,
    })
    expect(report.status).toBe('imported')
    expect(report.missingPhotos.length).toBeGreaterThan(0)
    const view = (await inject('GET', '/display-rules/current')).json<DisplayRulesView>()
    expect(view.rules.catalog).toHaveLength(53)
    expect(view.versions).toEqual(['2026-11-24', '2026-10-13'])
    const old = (
      await inject('GET', '/display-rules/current?version=2026-10-13')
    ).json<DisplayRulesView>()
    expect(old.version).toBe('2026-10-13')
    expect(old.photos.length).toBeGreaterThan(50)
    expect((await inject('GET', '/display-rules/current?version=2030-01-01')).statusCode).toBe(404)
    let task = (
      await inject('POST', '/display-tasks', {
        name: '内嵌新版核对店',
        market: 'domestic',
        siStyle: 'SI2.0',
      })
    ).json<DisplayTask>()
    expect(task.state.edits.moduleScheme).toBe('draft-2026')
    const uploaded = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/display-tasks/${task.id}/plan`,
      headers: { 'content-type': 'image/png', ...ifMatch(task.revision) },
      payload: png(500, 300),
    })
    task = uploaded.json<DisplayTask>()
    const response = await t.app.inject({
      method: 'PATCH',
      url: `/api/v1/display-tasks/${task.id}`,
      headers: ifMatch(task.revision),
      payload: {
        state: {
          ...task.state,
          tables: Array.from({ length: 3 }, (_, i) => ({
            id: `t${i}`,
            kind: 'island',
            x: (i + 1) / 4,
            y: 0.5,
            w: 0.05,
            h: 0.15,
            render: null,
            label: null,
          })),
          edits: {
            ...task.state.edits,
            moduleScheme: 'draft-2026',
            slots: { t0: { L1: 'Snap', E: 'Toast' } },
          },
        },
      },
    })
    expect(response.statusCode).toBe(200)
    const reloaded = (await inject('GET', `/display-tasks/${task.id}`)).json<DisplayTask>()
    expect(reloaded.state.edits.slots.t0).toEqual({ L1: 'Snap', E: 'Toast' })
    expect(reloaded.siStyle).toBe('SI2.0')
    expect(reloaded.state.edits.moduleScheme).toBe('draft-2026')
    const exported = await inject('POST', `/display-tasks/${task.id}/export`, {
      views: 'plan',
      tables3d: [],
    })
    expect(exported.statusCode).toBe(201)
    expect(exported.json<DisplayExport>().ruleVersion).toBe('2026-11-24')
    const switched = await t.app.inject({
      method: 'PATCH',
      url: `/api/v1/display-tasks/${task.id}`,
      headers: ifMatch(reloaded.revision),
      payload: {
        state: { ...reloaded.state, edits: { ...reloaded.state.edits, ruleVersion: old.version } },
      },
    })
    expect(switched.statusCode).toBe(200)
    const previous = (await inject('GET', `/display-tasks/${task.id}`)).json<DisplayTask>()
    expect(previous.state.edits.ruleVersion).toBe(old.version)
    expect(previous.state.edits.slots).toEqual(reloaded.state.edits.slots)
    const legacyWrite = await t.app.inject({
      method: 'PATCH',
      url: `/api/v1/display-tasks/${task.id}`,
      headers: ifMatch(previous.revision),
      payload: {
        state: { ...previous.state, edits: { ...previous.state.edits, ruleVersion: undefined } },
      },
    })
    expect(legacyWrite.json<DisplayTask>().state.edits.ruleVersion).toBe(old.version)
    const oldExport = await inject('POST', `/display-tasks/${task.id}/export`, {
      views: 'plan',
      tables3d: [],
    })
    expect(oldExport.json<DisplayExport>().ruleVersion).toBe(old.version)
    const ppt = await download(exported.json<DisplayExport>().pptx)
    const entries = unzipSync(new Uint8Array(ppt.rawPayload))
    const text = Object.entries(entries)
      .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .map(([, b]) => new TextDecoder().decode(b))
      .join('')
    expect(text).toContain('内盘合计：9 个；外框：3 个；含外框合计：12 个')
    expect(text).toContain('未确认实物可放性')
  })
  it('新建SI2.0渲染节点直接导出后仍保留默认2026方案', async () => {
    const chain = await renderChain(t, { projectName: '默认内嵌方案核对' })
    const render = await createNode(t, chain.project.id, {
      parentId: chain.white.id,
      kind: 'render',
      name: 'SI2.0渲染',
      siStyle: 'SI2.0',
      layout: placeholderLayout,
    })
    const url = `/nodes/${render.id}/display`
    const before = (await inject('GET', url)).json<NodeDisplay>()
    expect(before.edits.moduleScheme).toBe('draft-2026')
    const copy = async () => {
      const copied = await createNode(t, chain.project.id, {
        parentId: chain.white.id,
        sourceNodeId: render.id,
        kind: 'render',
        name: 'SI2.0渲染副本',
        siStyle: 'SI2.0',
        layout: placeholderLayout,
      })
      return (await inject('GET', `/nodes/${copied.id}/display`)).json<NodeDisplay>()
    }
    expect((await copy()).edits).toEqual(before.edits)
    const exported = await inject('POST', `${url}/export`, {
      planPng: png(400, 300).toString('base64'),
      planViewBox: [-1, -1, 10, 8],
    })
    expect(exported.statusCode).toBe(201)
    const after = (await inject('GET', url)).json<NodeDisplay>()
    expect(after.edits).toEqual(before.edits)
    expect(after.tables.map((table) => table.modules)).toEqual(
      before.tables.map((table) => table.modules),
    )
    // A pre-upgrade render can exist without any saved display row. It must stay legacy.
    await t.database.db.delete(schema.nodeDisplays).where(eq(schema.nodeDisplays.nodeId, render.id))
    const legacy = (await inject('GET', url)).json<NodeDisplay>()
    expect(legacy.edits.moduleScheme).toBeUndefined()
    expect(legacy.tables[0]?.modules).toEqual(['A2', 'D1', 'D8', 'A4'])
    expect((await copy()).edits).toEqual(legacy.edits)
    expect(
      (
        await inject('POST', `${url}/export`, {
          planPng: png(400, 300).toString('base64'),
          planViewBox: [-1, -1, 10, 8],
        })
      ).statusCode,
    ).toBe(201)
    const legacyReloaded = (await inject('GET', url)).json<NodeDisplay>()
    expect(legacyReloaded.edits.moduleScheme).toBeUndefined()
    expect(legacyReloaded.tables.map((table) => table.modules)).toEqual(
      legacy.tables.map((table) => table.modules),
    )
    const pinned = await t.app.inject({
      method: 'PUT',
      url: '/api/v1' + url,
      payload: { edits: { ...legacy.edits, ruleVersion: '2026-10-13' } },
    })
    expect(pinned.statusCode).toBe(200)
    const olderClient = await t.app.inject({
      method: 'PUT',
      url: '/api/v1' + url,
      headers: ifMatch(pinned.json<NodeDisplay>().revision),
      payload: { edits: { ...legacy.edits, ruleVersion: undefined } },
    })
    expect(olderClient.json<NodeDisplay>().ruleVersion).toBe('2026-10-13')
  })
})

it('回收站按状态隔离并恢复原展陈和版本，重复恢复返回404', async () => {
  const created = (
    await inject('POST', '/display-tasks', {
      name: '回收站回归',
      market: 'overseas',
      siStyle: 'SI2.0',
    })
  ).json<DisplayTask>()
  const url = '/display-tasks/' + created.id
  expect((await inject('DELETE', url)).statusCode).toBe(204)
  expect((await inject('GET', url)).statusCode).toBe(404)
  const active = (await inject('GET', '/display-tasks')).json<DisplayTaskList>()
  expect(active.some((x) => x.id === created.id)).toBe(false)
  const trash = (await inject('GET', '/display-tasks?status=deleted')).json<DisplayTaskList>()
  expect(trash.find((x) => x.id === created.id)).toMatchObject({
    name: created.name,
    market: 'overseas',
    siStyle: 'SI2.0',
  })
  expect((await inject('POST', url + '/restore')).statusCode).toBe(204)
  const restored = (await inject('GET', url)).json<DisplayTask>()
  expect(restored).toMatchObject({
    id: created.id,
    name: created.name,
    revision: created.revision + 1,
    state: created.state,
  })
  expect((await inject('POST', url + '/restore')).statusCode).toBe(404)
  expect((await inject('GET', '/display-tasks?status=invalid')).statusCode).toBe(400)
})

it('恢复没有显式规则版本的旧展陈保持历史规则与手动调整', async () => {
  const created = (
    await inject('POST', '/display-tasks', {
      name: '历史规则恢复',
      market: 'domestic',
      siStyle: 'SI2.0',
    })
  ).json<DisplayTask>()
  const [rules] = await t.database.db.select().from(schema.displayRuleSets).limit(1)
  if (!rules) throw Error('缺少测试规则')
  await t.database.db.insert(schema.displayRuleSets).values({
    version: '2020-01-01',
    sourceSha256: 'legacy-restore-regression',
    rules: { ...rules.rules, version: '2020-01-01' },
    importedAt: new Date('2020-01-01T00:00:00Z'),
  })
  const edits = { ...created.state.edits }
  delete edits.ruleVersion
  const state = {
    ...created.state,
    edits: { ...edits, orientation: 'portrait' as const, slots: { old: { A: 'preserved' } } },
  }
  const savedAt = new Date('2020-02-01T00:00:00Z')
  await t.database.db
    .update(schema.displayTasks)
    .set({ state, updatedAt: savedAt })
    .where(eq(schema.displayTasks.id, created.id))
  const url = '/display-tasks/' + created.id,
    before = (await inject('GET', url)).json<DisplayTask>()
  expect(before.state.edits.ruleVersion).toBe('2020-01-01')
  await inject('DELETE', url)
  expect((await inject('POST', url + '/restore')).statusCode).toBe(204)
  const after = (await inject('GET', url)).json<DisplayTask>()
  expect(after.state).toEqual(before.state)
  expect(after.updatedAt).toBe(savedAt.toISOString())
  expect(after.revision).toBe(before.revision + 1)
})
