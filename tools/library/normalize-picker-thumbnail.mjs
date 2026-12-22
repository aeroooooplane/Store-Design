import sharp from 'sharp'

export const THUMB_WIDTH = 216
export const THUMB_HEIGHT = 162
const PAD = 8

/** Remove only near-white matte connected to the image border. Existing alpha is authoritative. */
export async function normalizePickerThumbnail(
  input,
  {
    preserveWhite = false,
    cutoutPolygons = [],
    wordmarkWhiteMatte = false,
    keepDisplayScale = false,
    renderedFrame = false,
  } = {},
) {
  // 同机位预渲染图已经留好透明边距，裁边会改变同组模型的相对大小。
  if (renderedFrame) {
    const { width, height, hasAlpha } = await sharp(input).metadata()
    if (!hasAlpha || width * THUMB_HEIGHT !== height * THUMB_WIDTH)
      throw new Error('预渲染图需要透明通道和 4:3 画幅')
    const webp = await sharp(input)
      .resize(THUMB_WIDTH, THUMB_HEIGHT)
      .webp({ quality: 96, alphaQuality: 100 })
      .toBuffer()
    return {
      webp,
      audit: { sourceWidth: width, sourceHeight: height, hadAlpha: hasAlpha, renderedFrame },
    }
  }
  const { data, info } = await sharp(input, { density: 144, limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = info
  const count = w * h
  const protectedPixel = (i) => {
    const px = ((i % w) + 0.5) / w,
      py = (Math.floor(i / w) + 0.5) / h
    return cutoutPolygons.some((poly) => {
      let inside = false
      for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
        const [ax, ay] = poly[a],
          [bx, by] = poly[b]
        if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside
      }
      return inside
    })
  }
  if (cutoutPolygons.length)
    for (let i = 0; i < count; i++) if (!protectedPixel(i)) data[i * 4 + 3] = 0
  // Wordmarks are flat ink over a known white matte: unmatte every pixel,
  // including enclosed counters, while retaining the original appearance on white.
  if (wordmarkWhiteMatte) {
    let ink = 255
    for (let i = 0; i < count; i++)
      if (data[i * 4 + 3])
        ink = Math.min(ink, Math.round((data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3))
    for (let i = 0; i < count; i++) {
      const j = i * 4
      const gray = (data[j] + data[j + 1] + data[j + 2]) / 3
      const alpha = ink === 255 ? 0 : Math.max(0, Math.min(1, (255 - gray) / (255 - ink)))
      data[j] = data[j + 1] = data[j + 2] = ink
      data[j + 3] = Math.round(data[j + 3] * alpha)
    }
  }
  let transparent = 0
  for (let i = 0; i < count; i++) if (data[i * 4 + 3] < 250) transparent++
  let removed = 0
  if (!preserveWhite && transparent < count * 0.001) {
    const visited = new Uint8Array(count),
      queue = new Int32Array(count)
    let head = 0,
      tail = 0
    const visit = (i) => {
      if (visited[i]) return
      visited[i] = 1
      const j = i * 4,
        lo = Math.min(data[j], data[j + 1], data[j + 2]),
        hi = Math.max(data[j], data[j + 1], data[j + 2])
      if (lo < 253 || hi - lo > 2) return
      queue[tail++] = i
    }
    for (let x = 0; x < w; x++) {
      visit(x)
      visit((h - 1) * w + x)
    }
    for (let y = 0; y < h; y++) {
      visit(y * w)
      visit(y * w + w - 1)
    }
    while (head < tail) {
      const i = queue[head++],
        x = i % w,
        y = Math.floor(i / w)
      if (x) visit(i - 1)
      if (x + 1 < w) visit(i + 1)
      if (y) visit(i - w)
      if (y + 1 < h) visit(i + w)
    }
    // A wholly white source is content, not a removable background.
    if (tail < count * 0.995) {
      for (let n = 0; n < tail; n++) data[queue[n] * 4 + 3] = 0
      removed = tail
    }
  }
  let left = w,
    top = h,
    right = -1,
    bottom = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3] > 8) {
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x)
        bottom = Math.max(bottom, y)
      }
  if (right < left) throw new Error('缩略图没有可见主体')
  const crop = { left, top, width: right - left + 1, height: bottom - top + 1 }
  const legacyScale = Math.min(56 / w, 42 / h) * 3
  const fitWidth = keepDisplayScale
    ? Math.min(THUMB_WIDTH - PAD * 2, Math.max(1, Math.round(crop.width * legacyScale)))
    : THUMB_WIDTH - PAD * 2
  const fitHeight = keepDisplayScale
    ? Math.min(THUMB_HEIGHT - PAD * 2, Math.max(1, Math.round(crop.height * legacyScale)))
    : THUMB_HEIGHT - PAD * 2
  const fitted = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract(crop)
    .resize(fitWidth, fitHeight, { fit: 'inside' })
    .png()
    .toBuffer({ resolveWithObject: true })
  const webp = await sharp({
    create: { width: THUMB_WIDTH, height: THUMB_HEIGHT, channels: 4, background: '#00000000' },
  })
    .composite([
      {
        input: fitted.data,
        left: Math.floor((THUMB_WIDTH - fitted.info.width) / 2),
        top: Math.floor((THUMB_HEIGHT - fitted.info.height) / 2),
      },
    ])
    .webp({ quality: 92, alphaQuality: 100, lossless: wordmarkWhiteMatte })
    .toBuffer()
  return {
    webp,
    audit: {
      sourceWidth: w,
      sourceHeight: h,
      crop,
      removedBackgroundPixels: removed,
      hadAlpha: transparent >= count * 0.001,
      contentWidth: fitted.info.width,
      contentHeight: fitted.info.height,
    },
  }
}
