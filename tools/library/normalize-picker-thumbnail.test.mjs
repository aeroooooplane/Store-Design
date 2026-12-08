import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { normalizePickerThumbnail } from './normalize-picker-thumbnail.mjs'
const svg = (body) =>
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' + body + '</svg>')
test('白色底只去除外部连通区域，封闭白色模型表面保留', async () => {
  const result = await normalizePickerThumbnail(
    svg(
      '<path fill="white" d="M0 0h100v100H0z"/><rect x="30" y="30" width="40" height="40" fill="white" stroke="black" stroke-width="3"/>',
    ),
  )
  const { data, info } = await sharp(result.webp).raw().toBuffer({ resolveWithObject: true })
  assert.equal(info.channels, 4)
  assert.equal(data[3], 0)
  const c = (81 * 216 + 108) * 4
  assert.ok(data[c] > 245 && data[c + 3] === 255)
  assert.ok(result.audit.removedBackgroundPixels > 0)
})
test('已有透明图不再扣白，保留纯白模型与独立部件', async () => {
  const result = await normalizePickerThumbnail(
    svg(
      '<rect x="10" y="20" width="20" height="60" fill="white"/><rect x="70" y="20" width="20" height="60" fill="black"/>',
    ),
  )
  assert.equal(result.audit.removedBackgroundPixels, 0)
  assert.equal(result.audit.hadAlpha, true)
  assert.ok(result.audit.crop.width >= 80)
  assert.equal(Math.max(result.audit.contentWidth / 200, result.audit.contentHeight / 146), 1)
})
test('灯箱白色画面按完整画面保留', async () => {
  const result = await normalizePickerThumbnail(
    svg(
      '<path fill="white" d="M0 0h100v100H0z"/><rect x="60" width="40" height="100" fill="red"/>',
    ),
    { preserveWhite: true },
  )
  assert.equal(result.audit.removedBackgroundPixels, 0)
  assert.equal(result.audit.crop.width, 200)
})
test('空透明图拒绝，纯白画面保留', async () => {
  await assert.rejects(normalizePickerThumbnail(svg('')), /没有可见主体/)
  const result = await normalizePickerThumbnail(svg('<path fill="white" d="M0 0h100v100H0z"/>'))
  assert.equal(result.audit.removedBackgroundPixels, 0)
})
test('所有交付缩略图尺寸一致，外角透明且总量低于1MB', async () => {
  const dir = new URL('../../apps/web/src/features/workbench/model-thumbnails/', import.meta.url)
  const files = await fs.readdir(dir)
  assert.equal(files.length, 55)
  let bytes = 0
  for (const name of files) {
    const buffer = await fs.readFile(new URL(name, dir))
    bytes += buffer.length
    const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true })
    assert.equal(info.width, 216)
    assert.equal(info.height, 162)
    assert.equal(info.channels, 4)
    for (const pixel of [0, 215, 161 * 216, 162 * 216 - 1])
      assert.equal(data[pixel * 4 + 3], 0, name)
  }
  assert.ok(bytes < 1_000_000)
})

test('按已审核轮廓裁切时，保留与白底相连的白色模型面', async () => {
  const result = await normalizePickerThumbnail(
    svg(
      '<path fill="white" d="M0 0h100v100H0z"/><rect x="1" y="1" width="5" height="5" fill="red"/>',
    ),
    {
      cutoutPolygons: [
        [
          [0.3, 0.3],
          [0.7, 0.3],
          [0.7, 0.7],
          [0.3, 0.7],
        ],
      ],
    },
  )
  assert.equal(result.audit.crop.width, 80)
  assert.equal(result.audit.crop.height, 80)
  const { data } = await sharp(result.webp).raw().toBuffer({ resolveWithObject: true })
  assert.equal(data[(81 * 216 + 108) * 4 + 3], 255)
  assert.equal(data[3], 0)
})

test('字标闭合字腔去白底，白底观感保持，LOGO保留原字号', async () => {
  const input = svg(
    '<rect width="100" height="100" fill="white"/><rect x="20" y="20" width="60" height="60" fill="#333"/><rect x="35" y="35" width="30" height="30" fill="white"/>',
  )
  const result = await normalizePickerThumbnail(input, {
    wordmarkWhiteMatte: true,
    keepDisplayScale: true,
  })
  const { data } = await sharp(result.webp).raw().toBuffer({ resolveWithObject: true })
  assert.equal(data[(81 * 216 + 108) * 4 + 3], 0)
  assert.equal(result.audit.contentWidth, 76)
  assert.equal(result.audit.contentHeight, 76)
})
