import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { schema } from '@store/database'
import type { Project } from '@store/shared'
import { createProject, createSpace } from './fixtures.ts'
import { createTestApp } from './helpers.ts'
import type { TestApp } from './helpers.ts'

let t: TestApp

beforeAll(async () => {
  t = await createTestApp()
})

afterAll(async () => {
  await t.close()
})

const create = (body: Record<string, unknown>) => createProject(t, body)

function write(
  method: 'PATCH' | 'DELETE' | 'POST',
  url: string,
  revision?: number,
  payload?: object,
) {
  return t.app.inject({
    method,
    url,
    payload,
    headers: revision === undefined ? {} : { 'if-match': `"${revision}"` },
  })
}

describe('POST /projects', () => {
  it('creates a project with defaults and returns its revision as ETag', async () => {
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: ' 南京德基 ', shopType: 'side_hall' },
    })
    expect(response.statusCode).toBe(201)
    expect(response.headers.etag).toBe('"1"')
    expect(response.json()).toMatchObject({
      name: '南京德基',
      shopType: 'side_hall',
      market: 'domestic',
      siStyle: 'SI1.0',
      revision: 1,
      deletedAt: null,
    })
  })

  it('项目分类与原铺位独立保存，旧项目未分类并由列表同步返回', async () => {
    const legacy = await create({ name: '旧版分类验收', shopType: 'island' })
    const modern = await create({ name: '新版分类验收', storeType: 'exclusive' })
    expect(legacy).toMatchObject({ shopType: 'island', storeType: null })
    expect(modern).toMatchObject({ shopType: 'side_hall', storeType: 'exclusive' })
    const updated = await write('PATCH', '/api/v1/projects/' + legacy.id, legacy.revision, {
      storeType: 'camera_retailer',
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json()).toMatchObject({ storeType: 'camera_retailer', shopType: 'island' })
    const list = await t.app.inject({ url: '/api/v1/projects?q=' + encodeURIComponent('分类验收') })
    expect(list.json().items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: legacy.id,
          storeType: 'camera_retailer',
          shopType: 'island',
        }),
        expect.objectContaining({ id: modern.id, storeType: 'exclusive', shopType: 'side_hall' }),
      ]),
    )
  })

  it('explains validation failures field by field', async () => {
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '', shopType: 'flagship' },
    })
    expect(response.statusCode).toBe(400)
    const { error } = response.json()
    expect(error.code).toBe('VALIDATION_FAILED')
    expect(error.requestId).toEqual(expect.any(String))
    expect(error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      '/name',
      '/shopType',
    ])
  })

  it('rejects unknown fields such as a client-supplied owner', async () => {
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: 'A', shopType: 'zone', ownerId: 'someone' },
    })
    expect(response.statusCode).toBe(400)
  })
})

describe('GET /projects', () => {
  it('pages, searches literally and separates the recycle bin', async () => {
    const tag = `检索-${Date.now()}`
    const first = await create({ name: `${tag} 100%`, shopType: 'island' })
    await create({ name: `${tag} 普通`, shopType: 'island' })
    await write('DELETE', `/api/v1/projects/${first.id}`, 1)

    const active = await t.app.inject({
      method: 'GET',
      url: `/api/v1/projects?q=${encodeURIComponent(tag)}`,
    })
    expect(active.json()).toMatchObject({ total: 1, page: 1, pageSize: 20 })

    const literal = await t.app.inject({
      method: 'GET',
      url: `/api/v1/projects?status=all&q=${encodeURIComponent('100%')}`,
    })
    expect(literal.json().items.map((p: Project) => p.id)).toEqual([first.id])

    const bin = await t.app.inject({
      method: 'GET',
      url: '/api/v1/projects?status=deleted&pageSize=1',
    })
    expect(bin.json().items).toHaveLength(1)
    expect(bin.json().items[0].deletedAt).not.toBeNull()
  })

  it('rejects out-of-range paging parameters', async () => {
    const response = await t.app.inject({ method: 'GET', url: '/api/v1/projects?pageSize=1000' })
    expect(response.statusCode).toBe(400)
    expect(response.json().error.message).toBe('查询参数校验失败')
  })
})

describe('GET /projects/:id', () => {
  it('returns 404 for unknown ids and 400 for malformed ids', async () => {
    const missing = await t.app.inject({
      method: 'GET',
      url: '/api/v1/projects/00000000-0000-4000-8000-000000000000',
    })
    expect(missing.statusCode).toBe(404)
    expect(missing.json().error.code).toBe('NOT_FOUND')
    const malformed = await t.app.inject({ method: 'GET', url: '/api/v1/projects/not-a-uuid' })
    expect(malformed.statusCode).toBe(400)
  })
})

describe('optimistic locking', () => {
  it('requires If-Match, rejects stale revisions and bumps the revision on success', async () => {
    const project = await create({ name: '锁', shopType: 'zone' })
    const url = `/api/v1/projects/${project.id}`

    const missing = await write('PATCH', url, undefined, { siStyle: 'SI2.0' })
    expect(missing.statusCode).toBe(428)
    expect(missing.json().error.code).toBe('REVISION_REQUIRED')

    const updated = await write('PATCH', url, 1, { siStyle: 'SI2.0' })
    expect(updated.statusCode).toBe(200)
    expect(updated.headers.etag).toBe('"2"')
    expect(updated.json()).toMatchObject({ siStyle: 'SI2.0', revision: 2 })

    const stale = await write('PATCH', url, 1, { name: '旧窗口' })
    expect(stale.statusCode).toBe(409)
    expect(stale.json().error).toMatchObject({
      code: 'REVISION_CONFLICT',
      details: { currentRevision: 2 },
    })
  })

  it('accepts weak and unquoted ETags but rejects garbage', async () => {
    const project = await create({ name: 'ETag', shopType: 'zone' })
    const url = `/api/v1/projects/${project.id}`
    const weak = await t.app.inject({
      method: 'PATCH',
      url,
      payload: { name: '弱 ETag' },
      headers: { 'if-match': 'W/"1"' },
    })
    expect(weak.statusCode).toBe(200)
    const garbage = await t.app.inject({
      method: 'PATCH',
      url,
      payload: { name: 'x' },
      headers: { 'if-match': 'abc' },
    })
    expect(garbage.statusCode).toBe(400)
  })
})

describe('recycle bin', () => {
  it('soft-deletes, blocks edits while deleted, restores and audits both actions', async () => {
    const project = await create({ name: '回收站', shopType: 'island' })
    const url = `/api/v1/projects/${project.id}`

    const deleted = await write('DELETE', url, 1)
    expect(deleted.statusCode).toBe(200)
    expect(deleted.json().deletedAt).not.toBeNull()

    const edit = await write('PATCH', url, 2, { name: '改名' })
    expect(edit.statusCode).toBe(409)
    expect(edit.json().error.code).toBe('INVALID_STATE')

    const deletedTwice = await write('DELETE', url, 2)
    expect(deletedTwice.json().error.code).toBe('INVALID_STATE')

    const restored = await write('POST', `${url}/restore`, 2)
    expect(restored.statusCode).toBe(200)
    expect(restored.json()).toMatchObject({ deletedAt: null, revision: 3 })

    const events = await t.database.db
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, project.id))
    expect(events.map((e) => e.action).sort()).toEqual(['create', 'delete', 'restore'])
    expect(events.every((e) => e.actorKind === 'visitor' && e.requestId)).toBe(true)
  })
})

it('加入历史项目只复制，保留原版本，删除和恢复不改变归属', async () => {
  const p = await create({ name: '验收副本772' })
  const space = await createSpace(t, p.id)
  const path = '/api/v1/projects/' + p.id
  const original = (await t.app.inject({ url: path })).json<Project>()
  const count = async (status: string) =>
    (await t.app.inject({ url: '/api/v1/projects?q=772&status=' + status })).json<{
      total: number
    }>().total
  expect((await write('POST', path + '/history-copy', 99)).statusCode).toBe(409)
  const r = await write('POST', path + '/history-copy', original.revision)
  expect(r.statusCode, r.body).toBe(201)
  const copy = r.json<Project>()
  expect(copy.isHistorical).toBe(true)
  expect(copy.id).not.toBe(p.id)
  expect((await t.app.inject({ url: path })).json()).toEqual(original)
  const [node] = await t.database.db
    .select()
    .from(schema.designNodes)
    .where(eq(schema.designNodes.projectId, copy.id))
  expect(node?.id).not.toBe(space.id)
  expect(node?.name).toBe(space.name)
  expect(await count('active')).toBe(1)
  expect(await count('history')).toBe(1)
  const cp = '/api/v1/projects/' + copy.id
  expect((await write('POST', cp + '/history-copy', 1)).statusCode).toBe(409)
  await write('DELETE', cp, 1)
  expect(await count('history')).toBe(0)
  expect(await count('deleted')).toBe(1)
  await write('POST', cp + '/restore', 2)
  expect(await count('history')).toBe(1)
  expect((await t.app.inject({ url: path })).json()).toEqual(original)
})
