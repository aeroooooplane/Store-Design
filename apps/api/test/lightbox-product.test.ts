import { it, expect } from 'vitest'
import { createTestApp } from './helpers.ts'
import { createProject, createSpace, postNode } from './fixtures.ts'
it('灯箱新品选择在真实节点保存和重新读取后保留，无效及旧型号被拒绝', async () => {
  const t = await createTestApp()
  try {
    const project = await createProject(t, { name: '灯箱持久化', shopType: 'island' }),
      space = await createSpace(t, project.id)
    const item = {
      id: 'box',
      assetId: 'asset-90000003',
      function: 'signage',
      name: '灯箱',
      cx: 2,
      cz: 2,
      rotation: 0,
      w: 1.7,
      d: 0.08,
      h: 0.98,
      mount: 'wall',
      elevation: 1.42,
      lightboxProduct: 'x6',
    }
    const body = {
      kind: 'plan',
      parentId: space.id,
      name: '方案',
      layout: { schemaVersion: 3, items: [item], planning: null },
    }
    const posted = await postNode(t, project.id, body)
    expect(posted.statusCode).toBe(201)
    const id = posted.json().node.id,
      read = await t.app.inject({ url: '/api/v1/nodes/' + id })
    expect(read.json().layout.items[0].lightboxProduct).toBe('x6')
    const bad = await postNode(t, project.id, {
      ...body,
      layout: { ...body.layout, items: [{ ...item, lightboxProduct: 'x5' }] },
    })
    expect(bad.statusCode).toBe(400)
  } finally {
    await t.close()
  }
})
