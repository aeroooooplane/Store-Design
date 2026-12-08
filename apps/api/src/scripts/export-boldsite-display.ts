import { copyFile, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { inArray } from 'drizzle-orm'
import sharp from 'sharp'
import { createDatabase, schema } from '@store/database'
import { DisplayRulesViewSchema } from '@store/shared'
import { AppError } from '../lib/app-error.ts'
import { resolveStoredFile, sha256File } from '../lib/storage.ts'
import { listDisplayBodies } from '../modules/displays/bodies.ts'
import { innerTrayPicture } from '../modules/displays/inner-trays.ts'
import { rulesView } from '../modules/displays/common.ts'
import { importDisplayRules } from '../modules/displays/importer.ts'
import { DISPLAY_RESOURCE_DIR, DISPLAY_WORKBOOK } from '../modules/displays/workbook.ts'

const [resourceArg, catalogArg, historyArg] = process.argv.slice(2)
if (!resourceArg || !catalogArg) {
  throw new Error(
    '用法：node apps/api/src/scripts/export-boldsite-display.ts <资源库目录> <新建目录快照>',
  )
}
const resource = path.resolve(resourceArg)
const catalog = path.resolve(catalogArg)
const lock = JSON.parse(
  await readFile(new URL('../../../../resources.lock.json', import.meta.url), 'utf8'),
) as {
  requiredFiles: Record<string, string>
}
const workbook = path.join(resource, DISPLAY_WORKBOOK)
const version = await sha256File(workbook)
if (version !== lock.requiredFiles[DISPLAY_WORKBOOK]?.toLowerCase()) {
  throw new Error('展陈规则工作簿与当前发布的版本锁不一致')
}
const indexFile = path.join(catalog, 'index.json')
const index = JSON.parse(await readFile(indexFile, 'utf8')) as {
  manifest: string
  items: unknown[]
  files: Record<string, { name: string; contentType: string; sha256: string }>
}
if (!index.manifest || !Array.isArray(index.items) || !index.files)
  throw new Error('请使用新建的模型目录快照')

const db = createDatabase('pglite://memory')
try {
  await db.migrate()
  const roots = { resource, storage: catalog }
  const report = await importDisplayRules(db.db, roots)
  if (report.status !== 'imported' || report.photos === 0 || report.missingPhotos.length > 0) {
    throw new Error('正式展陈规则或照片不完整：' + JSON.stringify(report))
  }
  const view = DisplayRulesViewSchema.parse(await rulesView(db.db))
  const history = historyArg
    ? (JSON.parse(await readFile(path.resolve(historyArg), 'utf8')) as {
        views: unknown[]
        sources: Record<string, string>
        files: Record<string, { storageKey: string; sha256: string }>
      })
    : null
  if (history && history.sources[view.version] !== version)
    throw new Error('历史规则快照的现行工作簿与正式资源锁不一致')
  const views = [
    ...(history?.views ?? []).map((value) => DisplayRulesViewSchema.parse(value)),
    view,
  ].filter((value, i, all) => all.findIndex((v) => v.version === value.version) === i)
  const versions = views
    .map((value) => value.version)
    .sort()
    .reverse()
  view.versions = versions
  for (const value of views) value.versions = versions
  const currentView = views.find((value) => value.version === view.version)!
  const table = schema.storedFiles
  const ids = [
    ...new Set(
      views.flatMap((value) =>
        value.rules.photos.flatMap((photo) => (photo.fileId ? [photo.fileId] : [])),
      ),
    ),
  ]
  const bodies = await listDisplayBodies(db.db, roots)
  const bodyIds = bodies.bodies.map((body) => body.url.split('/').at(-1) ?? '')
  const currentFiles = await db.db
    .select()
    .from(table)
    .where(inArray(table.id, [...ids, ...bodyIds]))
  const files = currentFiles.map(({ id, root, storageKey, sha256, kind }) => ({
    id,
    root,
    storageKey,
    sha256,
    kind,
  }))
  for (const id of ids) {
    if (files.some((file) => file.id === id)) continue
    const old = history?.files[id]
    if (!old) throw new Error('历史展陈照片缺少来源哈希：' + id)
    files.push({ id, root: 'resource', kind: 'display-photo', ...old })
  }
  for (const f of files) {
    if (f.root !== 'resource' || !f.storageKey.startsWith(DISPLAY_RESOURCE_DIR + '/')) {
      throw new Error('图像不在正式展陈目录')
    }
    const { file } = await resolveStoredFile(roots, 'resource', f.storageKey)
    if ((await sha256File(file)) !== f.sha256) throw new Error('展陈图像与入库字节不一致')
    const model = f.kind === 'display-body'
    const name = f.id + (model ? '.glb' : '.webp')
    const output = path.join(catalog, 'files', name)
    if (index.files[f.id]) throw new Error('模型目录中已经存在此展陈图像')
    if (model) await copyFile(file, output)
    else {
      await sharp(file)
        .rotate()
        .resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toFile(output)
    }
    index.files[f.id] = {
      name,
      contentType: model ? 'model/gltf-binary' : 'image/webp',
      sha256: await sha256File(output),
    }
  }
  const trays: Record<string, string> = {}
  const modules = [
    ...new Map(
      views.flatMap((value) => value.rules.modules).map((module) => [module.id, module]),
    ).values(),
  ]
  for (const version of ['legacy', '2026', '2026-11-05'] as const) {
    for (const module of modules) {
      try {
        const data = await innerTrayPicture(roots, version, module.id)
        const id = randomUUID()
        const name = id + '.png'
        const destination = path.join(catalog, 'files', name)
        await writeFile(destination, data, { flag: 'wx' })
        index.files[id] = { name, contentType: 'image/png', sha256: await sha256File(destination) }
        trays[version + '/' + module.id] = id
      } catch (error) {
        // The shared selector rejects IDs that do not have a picture for this guide edition.
        if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error
      }
    }
  }
  if ((await sha256File(workbook)) !== version) throw new Error('导出期间展陈规则工作簿发生变化')
  const pending = path.join(catalog, 'display-index.next')
  await writeFile(pending, JSON.stringify(index) + '\n', { flag: 'wx' })
  await rename(pending, indexFile)
  await writeFile(
    path.join(catalog, 'display.json'),
    JSON.stringify({
      rules: currentView,
      versions: Object.fromEntries(views.map((value) => [value.version, value])),
      bodies,
      trays,
    }) + '\n',
    { flag: 'wx' },
  )
  console.log(
    JSON.stringify({
      displayVersion: view.version,
      photos: ids.length,
      bodies: bodyIds.length,
      trayPictures: Object.keys(trays).length,
      source: version,
    }),
  )
} finally {
  await db.close()
}
