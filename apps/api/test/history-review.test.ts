import { test, expect } from 'vitest'
import { schema } from '@store/database'
import { eq } from 'drizzle-orm'
import { createTestApp } from './helpers.ts'
import { createProject, createSpace, seedLegacyEdit, layoutOf, seedStoredFile } from './fixtures.ts'
test('历史审核绑定项目、节点及原图，独立保存并拒绝过期记录', async () => {
  const t = await createTestApp()
  try {
    const p = await createProject(t, { name: '复刻样本', shopType: 'side_hall', siStyle: 'SI1.0' })
    const s = await createSpace(t, p.id)
    const node = await seedLegacyEdit(t, p.id, s.id, '样本', layoutOf())
    const url = '/api/v1/projects/' + p.id + '/nodes/' + node.id + '/reviews'
    const get = () => t.app.inject({ method: 'GET', url })
    expect((await get()).statusCode).toBe(404)
    await t.database.db
      .update(schema.projects)
      .set({ isHistorical: true })
      .where(eq(schema.projects.id, p.id))
    const f = await seedStoredFile(t, { storageKey: 'example.jpg' })
    const [u] = await t.database.db
      .insert(schema.planUploads)
      .values({ projectId: p.id, fileId: f.id, width: 1000, height: 800 })
      .returning()
    const payload = {
      action: 'confirm',
      previous: null,
      layout: node.layout,
      note: '已核',
      paper: { uploadId: u?.id, x: -1, z: -2, width: 12 },
    }
    const post = (patch: object) =>
      t.app.inject({ method: 'POST', url, payload: { ...payload, ...patch } })
    expect(
      (await post({ paper: { ...payload.paper, uploadId: crypto.randomUUID() } })).statusCode,
    ).toBe(404)
    expect((await post({})).statusCode).toBe(200)
    expect((await post({})).statusCode).toBe(409)
    const first = (await get()).json().records[0]
    expect(first.detail.note).toBe('已核')
    expect(
      (await post({ previous: first.id, action: 'revise', note: '检查门位' })).statusCode,
    ).toBe(200)
    expect((await get()).json().records).toHaveLength(2)
    expect(await t.database.db.select().from(schema.projectDrafts)).toHaveLength(0)
  } finally {
    await t.close()
  }
})
