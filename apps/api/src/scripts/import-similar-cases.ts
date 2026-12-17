import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { createDatabase, schema } from '@store/database'
import {
  SimilarCaseIndexSchema,
  SimilarCasePlanCalibrationSchema,
  SimilarCaseShellSchema,
  SiStyleSchema,
  distance,
  distanceToBoundary,
  isSimplePolygon,
  locatePoint,
  polygonArea,
  similarCaseIndexId,
} from '@store/shared'
import type { Point, ShopType, SimilarCase, SimilarCaseOpening } from '@store/shared'
import { z } from 'zod'
import { loadConfig } from '../config/env.ts'
import { sha256File } from '../lib/storage.ts'

const exec = promisify(execFile)
const digest = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex')
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')

function pngSize(image: Buffer): [number, number] {
  if (
    image.length < 24 ||
    !image.subarray(0, 8).equals(pngSignature) ||
    image.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    throw new Error('原平面图 PNG 无法读取像素尺寸')
  }
  return [image.readUInt32BE(16), image.readUInt32BE(20)]
}
const xy = z.tuple([z.number(), z.number()])
const hex = z.string().regex(/^[a-f0-9]{64}$/u)
const page = z.number().int().positive()
const inputStore = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
  name: z.string().trim().min(1).max(180),
  shape: z.string(),
  si: z.unknown(),
  reviewStatus: z.string(),
  sourceFacts: z.object({ note: z.string().optional() }).nullish(),
  calibration: z.object({
    status: z.string(),
    verified: z.boolean(),
    mmPerPixel: z.number().positive(),
    page,
  }),
  source: z.object({
    path: z.string(),
    page,
    image: z.string(),
    imageSha256: hex,
    sourceSha256: hex,
  }),
  objects: z.array(
    z.object({
      type: z.string(),
      label: z.string(),
      sourceLayer: z.string(),
      geometry: z.object({ kind: z.string(), points: z.array(xy).optional() }),
      attributes: z
        .object({
          phase: z.string().optional(),
          role: z.string().optional(),
          normallyPassable: z.boolean().optional(),
        })
        .nullish(),
      provenance: z.object({
        coordinatePage: page,
        sourceSha256: hex,
        evidence: z.string().trim().min(1),
        origin: z.string().optional(),
      }),
    }),
  ),
})
const archivedStore = z.object({
  source: z.object({ sha256: hex, page_count: page }),
  aliases: z.object({ filenames: z.array(z.string()) }),
  pages: z.object({
    render_pages: z.array(page),
    render_status: z.string(),
  }),
})
type InputStore = z.infer<typeof inputStore>
type FileRow = typeof schema.storedFiles.$inferInsert
const shopTypes: Record<string, ShopType> = {
  边厅店: 'side_hall',
  中岛店: 'island',
  专区: 'zone',
  专区店: 'zone',
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/u, ''))
}

function cleanPolygon(points: Point[]) {
  const cleaned: Point[] = []
  for (const point of points) {
    const previous = cleaned.at(-1)
    if (!previous || distance(previous, point) >= 0.002) cleaned.push(point)
  }
  if (cleaned.length > 1 && distance(cleaned[0]!, cleaned.at(-1)!) < 0.002) cleaned.pop()
  return cleaned
}

function hasDrawingOrigin(origin: string | undefined, layer: '01' | '02') {
  return (
    origin === 'manual-layer-' + layer ||
    origin === 'manual-review' ||
    origin === 'manual-hardscape-review' ||
    (layer === '02' && origin === 'manual-review-06')
  )
}

function shellFor(store: InputStore, shopType: ShopType) {
  const objects = store.objects.filter(
    (item) =>
      item.provenance.coordinatePage === store.source.page &&
      item.provenance.sourceSha256 === store.source.sourceSha256,
  )
  const areas = objects.filter(
    (item) =>
      item.type === 'design-area' &&
      item.sourceLayer === '01' &&
      hasDrawingOrigin(item.provenance.origin, '01') &&
      item.geometry.kind === 'polygon' &&
      item.geometry.points &&
      item.geometry.points.length >= 3,
  )
  const largest = areas.sort(
    (a, b) => polygonArea(b.geometry.points!) - polygonArea(a.geometry.points!),
  )
  const footprint = largest[0]?.geometry.points
  const alternate = largest[1]?.geometry.points
  if (!footprint) throw new Error('缺少图纸清洗 1 的人工设计范围标注')
  if (alternate && polygonArea(alternate) > polygonArea(footprint) * 0.15) {
    throw new Error('图纸设计范围有多个主体，待人工复核')
  }
  const x0 = Math.min(...footprint.map(([x]) => x))
  const y0 = Math.min(...footprint.map(([, y]) => y))
  const metres = store.calibration.mmPerPixel / 1000
  const convert = ([x, y]: Point): [number, number] => [
    Math.round((x - x0) * metres * 1000) / 1000,
    Math.round((y - y0) * metres * 1000) / 1000,
  ]
  const boundary = cleanPolygon(footprint.map(convert))
  const structures = objects.filter(
    (item) => item.sourceLayer === '02' && hasDrawingOrigin(item.provenance.origin, '02'),
  )
  const fixed = structures.flatMap((item) => {
    if (
      item.attributes?.phase !== 'existing' ||
      item.geometry.kind !== 'polygon' ||
      !item.geometry.points ||
      !['wall', 'column', 'shaft', 'stair'].includes(item.type)
    )
      return []
    const poly = cleanPolygon(item.geometry.points.map(convert))
    if (!isSimplePolygon(poly) || polygonArea(poly) < 0.025) return []
    const centre: Point = [
      poly.reduce((sum, point) => sum + point[0], 0) / poly.length,
      poly.reduce((sum, point) => sum + point[1], 0) / poly.length,
    ]
    if (
      locatePoint(centre, boundary) === 'outside' &&
      !poly.some((point) => locatePoint(point, boundary) !== 'outside')
    )
      return []
    if (
      item.type === 'wall' &&
      !poly.some(
        (point) =>
          locatePoint(point, boundary) === 'inside' && distanceToBoundary(point, boundary) > 0.45,
      )
    )
      return []
    return [poly]
  })
  const openingObjects = structures.filter(
    (item) =>
      ['opening', 'entrance'].includes(item.type) &&
      item.geometry.kind === 'polyline' &&
      item.attributes?.normallyPassable !== false &&
      (['public_entry', 'public_access', 'secondary_entry'].includes(item.attributes?.role ?? '') ||
        /主入口|主开口|主营业|主顾客|开放边|营业开口|顾客.*通行|公开通行/u.test(
          item.label + ' ' + item.provenance.evidence,
        )) &&
      !/消防|后勤|员工|仓库|二层|员工区/u.test(item.label),
  )
  const entrances = openingObjects.filter((item) => item.attributes?.role === 'public_entry')
  const openings = openingObjects.flatMap((item): SimilarCaseOpening[] => {
    const isMain =
      /主入口|主开口|主营业|主顾客/u.test(item.label) ||
      (shopType !== 'island' && entrances.length === 1 && entrances[0] === item)
    const kind = isMain ? 'main' : 'open'
    const points = item.geometry.points?.map(convert) ?? []
    return points.slice(1).flatMap((b, index) => {
      const a = points[index]!
      const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      return distance(a, b) >= 0.2 && distanceToBoundary(middle, boundary) <= 0.9
        ? [{ a, b, kind }]
        : []
    })
  })
  const explicitNoObstacles = /无独立结构柱|无原结构柱|无(?:建筑|结构)柱且无/u.test(
    store.sourceFacts?.note ?? '',
  )
  const shell = SimilarCaseShellSchema.parse({
    boundary,
    obstacles: fixed.length || explicitNoObstacles ? fixed : null,
    openings: openings.length ? openings : null,
  })
  const originPx: Point = [x0, y0]
  return { shell, originPx }
}

function fileId(sha: string) {
  return (
    sha.slice(0, 8) +
    '-' +
    sha.slice(8, 12) +
    '-4' +
    sha.slice(13, 16) +
    '-8' +
    sha.slice(17, 20) +
    '-' +
    sha.slice(20, 32)
  )
}

async function stageFile(
  root: string,
  buffer: Buffer,
  suffix: 'png' | 'jpg' | 'json',
  name: string,
  fixedId?: string,
): Promise<FileRow> {
  const sha256 = digest(buffer)
  const storageKey = 'similar-cases/' + sha256 + '.' + suffix
  const output = path.join(root, storageKey)
  const temp = output + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, buffer, { flag: 'wx' })
    await rename(temp, output)
  } finally {
    await rm(temp, { force: true })
  }
  return {
    id: fixedId ?? fileId(sha256),
    root: 'storage',
    storageKey,
    kind: 'similar-case',
    contentType:
      suffix === 'json'
        ? 'application/json; charset=utf-8'
        : suffix === 'png'
          ? 'image/png'
          : 'image/jpeg',
    bytes: buffer.length,
    sha256,
    originalName: name,
  }
}

async function renderAssets(
  store: InputStore,
  metadataPath: string | undefined,
  pdfRoot: string,
  storageRoot: string,
  poppler: string,
): Promise<{ page: number; file: FileRow }[]> {
  if (!metadataPath) return []
  const metadata = archivedStore.safeParse(await readJson(metadataPath))
  if (
    !metadata.success ||
    metadata.data.pages.render_status !== '有效果图' ||
    metadata.data.source.sha256 !== store.source.sourceSha256
  )
    return []
  const sources = [
    path.join(pdfRoot, path.basename(store.source.path)),
    ...metadata.data.aliases.filenames.map((name) => path.join(pdfRoot, path.basename(name))),
    store.source.path,
  ]
  let pdf: string | undefined
  for (const source of new Set(sources)) {
    if ((await sha256File(source).catch(() => null)) === store.source.sourceSha256) {
      pdf = source
      break
    }
  }
  if (!pdf) return []
  const renders = []
  for (const number of [...new Set(metadata.data.pages.render_pages)]
    .filter((n) => n !== store.source.page && n <= metadata.data.source.page_count)
    .slice(0, 3)) {
    const output = path.join(storageRoot, 'similar-cases', randomUUID())
    try {
      await exec(
        poppler,
        [
          '-f',
          String(number),
          '-l',
          String(number),
          '-singlefile',
          '-scale-to',
          '1700',
          '-jpeg',
          pdf,
          output,
        ],
        { timeout: 30_000, windowsHide: true },
      )
      const originalName = store.name + ' - 效果图 ' + number + '.jpg'
      renders.push({
        page: number,
        file: await stageFile(storageRoot, await readFile(output + '.jpg'), 'jpg', originalName),
      })
    } catch {
      console.warn(store.id + ' 第 ' + number + ' 页效果图不可用')
    } finally {
      await rm(output + '.jpg', { force: true })
    }
  }
  return renders
}

const cli = parseArgs({
  options: {
    package: { type: 'string', multiple: true },
    archive: { type: 'string' },
    pdfs: { type: 'string' },
    poppler: { type: 'string' },
  },
})
const packages = cli.values.package ?? []
const config = loadConfig()
if (!packages.length) throw new Error('请至少用 --package 指定一个含标注数据和原平面图的审核包目录')
if (!['127.0.0.1', 'localhost', '::1'].includes(config.host) || config.nodeEnv === 'production') {
  throw new Error('此导入工具仅用于本机工作台的内部图纸。')
}
const archive = cli.values.archive ?? path.join(config.resourceRoot, '09_门店档案')
const pdfs = cli.values.pdfs ?? path.join(config.resourceRoot, '01_各门店原图纸')
const metadata = new Map(
  (await readdir(archive, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name.includes('__'))
    .map((entry) => [entry.name.split('__', 1)[0], path.join(archive, entry.name, 'store.json')]),
)
const holdout = z
  .array(z.object({ store_id: z.string(), 门店: z.string() }))
  .parse(await readJson(path.join(archive, '金标准名单.json')))
const normalize = (name: string) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')
const excludedIds = new Set(holdout.map((item) => item.store_id))
const excludedNames = new Set(holdout.map((item) => normalize(item.门店)))
const cases: SimilarCase[] = []
const files = new Map<string, FileRow>()
const seenIds = new Set<string>()
const seenNames = new Set<string>()
await mkdir(path.join(config.storageRoot, 'similar-cases'), { recursive: true })

for (const directory of packages) {
  const input = z
    .object({ stores: z.array(z.unknown()) })
    .parse(await readJson(path.join(directory, '标注数据.json')))
  for (const raw of input.stores) {
    const parsed = inputStore.safeParse(raw)
    if (!parsed.success) {
      const id = z.object({ id: z.string() }).safeParse(raw)
      console.warn(
        (id.data?.id ?? '未识别门店') +
          ' 标注格式或证据缺失：' +
          parsed.error.issues[0]?.path.join('.'),
      )
      continue
    }
    const store = parsed.data
    const name = normalize(store.name)
    if (
      excludedIds.has(store.id) ||
      excludedNames.has(name) ||
      seenIds.has(store.id) ||
      seenNames.has(name)
    )
      continue
    const shopType = shopTypes[store.shape]
    try {
      if (
        !shopType ||
        !store.reviewStatus.includes('复核') ||
        store.calibration.status !== 'confirmed' ||
        !store.calibration.verified ||
        store.calibration.page !== store.source.page
      ) {
        throw new Error('铺位、复核状态或比例尚未确认')
      }
      const { shell, originPx } = shellFor(store, shopType)
      if (!/^[A-Za-z0-9_-]+\.png$/u.test(store.source.image)) throw new Error('原平面图文件名无效')
      const original = await readFile(path.join(directory, 'images', store.source.image))
      if (digest(original) !== store.source.imageSha256) throw new Error('原平面图校验失败')
      const calibration = SimilarCasePlanCalibrationSchema.parse({
        mmPerPixel: store.calibration.mmPerPixel,
        originPx,
        imageSizePx: pngSize(original),
      })
      const plan = await stageFile(
        config.storageRoot,
        original,
        'png',
        store.name + ' - 原始平面.png',
      )
      const renders = await renderAssets(
        store,
        metadata.get(store.id),
        pdfs,
        config.storageRoot,
        cli.values.poppler ?? 'pdftoppm',
      ).catch(() => {
        console.warn(store.id + ' 未找到可对应的效果图')
        return []
      })
      cases.push({
        id: store.id,
        name: store.name,
        shopType,
        si: SiStyleSchema.safeParse(store.si).data ?? null,
        ...shell,
        plan: {
          fileId: plan.id!,
          page: store.source.page,
          calibration,
        },
        renders: renders.map((render) => ({ fileId: render.file.id!, page: render.page })),
      })
      seenIds.add(store.id)
      seenNames.add(name)
      for (const file of [plan, ...renders.map((render) => render.file)]) files.set(file.id!, file)
    } catch (error) {
      console.warn(store.id + ' 跳过：' + (error instanceof Error ? error.message : '资料不完整'))
    }
  }
}

if (!cases.length) throw new Error('没有可导入的已复核案例，现有目录保留。')
const result = SimilarCaseIndexSchema.parse({ version: 1, cases })
const index = await stageFile(
  config.storageRoot,
  Buffer.from(JSON.stringify(result)),
  'json',
  '相似案例目录.json',
  similarCaseIndexId,
)
const database = createDatabase(config.databaseUrl)
try {
  await database.db.transaction(async (tx) => {
    await tx
      .insert(schema.storedFiles)
      .values([...files.values()])
      .onConflictDoNothing()
    await tx
      .insert(schema.storedFiles)
      .values(index)
      .onConflictDoUpdate({
        target: schema.storedFiles.id,
        set: { storageKey: index.storageKey, sha256: index.sha256, bytes: index.bytes },
      })
  })
} finally {
  await database.close()
}
console.log(
  '已导入 ' +
    cases.length +
    ' 家案例，' +
    cases.filter((item) => item.renders.length).length +
    ' 家有同版本效果图，' +
    cases.filter((item) => item.obstacles !== null).length +
    ' 家有已核对固定结构，' +
    cases.filter((item) => item.openings !== null).length +
    ' 家有开口证据。',
)
