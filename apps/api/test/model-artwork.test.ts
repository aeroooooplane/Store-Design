import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { ModelArtworkSchema, rectangleSpace, wallArtAsset } from '@store/shared'
import { createTestApp, png, type TestApp } from './helpers.ts'
import { createProject, createSpace, createNode, getNode } from './fixtures.ts'

let t: TestApp, dir: string, projectId: string
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'model-artwork-'))
  t = await createTestApp({ STORAGE_ROOT: dir })
  projectId = (
    await createProject(t, {
      name: '虚构画面测试',
      shopType: 'side_hall',
      market: 'domestic',
      siStyle: 'SI2.0',
    })
  ).id
})
afterAll(async () => {
  await t?.close()
  if (dir) await rm(dir, { recursive: true, force: true })
})
const upload = (data: Buffer, name = '测试画面.png') =>
  t.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/model-artwork?name=${encodeURIComponent(name)}`,
    headers: { 'content-type': 'image/png' },
    payload: data,
  })

it('限制纹理尺寸、按内容复用文件并仅提供登记的图片', async () => {
  const first = await upload(png(3200, 1600))
  expect(first.statusCode).toBe(201)
  const image = ModelArtworkSchema.parse(first.json())
  expect(image).toMatchObject({ width: 1600, height: 800, fit: 'contain' })
  expect((await upload(png(3200, 1600))).json().fileId).toBe(image.fileId)
  const file = await t.app.inject(`/api/v1/model-artwork/${image.fileId}`)
  expect(file.statusCode).toBe(200)
  expect(file.headers['content-type']).toContain('image/webp')
  expect(
    (
      await t.app.inject({
        url: `/api/v1/model-artwork/${image.fileId}`,
        headers: { 'if-none-match': file.headers.etag! },
      })
    ).statusCode,
  ).toBe(304)
})
it('画面随方案保存和读取，不影响同款另一实例', async () => {
  const image = ModelArtworkSchema.parse((await upload(png(400, 600))).json())
  const space = await createSpace(t, projectId, rectangleSpace(8, 6, 3.2))
  const asset = wallArtAsset()
  const item = {
    id: 'lightbox-1',
    assetId: asset.id,
    function: asset.function,
    name: asset.name,
    cx: 3,
    cz: 0.05,
    rotation: 0,
    ...asset.footprint,
    mount: 'embedded',
    elevation: 1,
    artwork: image,
  }
  const node = await createNode(t, projectId, {
    parentId: space.id,
    kind: 'plan',
    name: '画面方案',
    layout: {
      schemaVersion: 3,
      items: [item, { ...item, id: 'lightbox-2', cx: 6, artwork: null }],
      fixtures: [],
      planning: null,
    },
  })
  const saved = await getNode(t, node.id)
  expect(saved.layout?.items[0]?.artwork).toEqual(image)
  expect(saved.layout?.items[1]?.artwork).toBeNull()
})
it('拒绝伪装图片、过大请求与不存在项目', async () => {
  expect((await upload(Buffer.from('<svg onload="alert(1)"/>'))).statusCode).toBe(400)
  expect((await upload(Buffer.alloc(16 * 1024 * 1024 + 1))).statusCode).toBe(413)
  expect(
    (
      await t.app.inject({
        method: 'POST',
        url: '/api/v1/projects/00000000-0000-4000-8000-000000000000/model-artwork',
        headers: { 'content-type': 'image/png' },
        payload: png(10, 10),
      })
    ).statusCode,
  ).toBe(404)
})
