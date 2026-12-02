import { MAX_ARTWORK_FILE_BYTES, MAX_ARTWORK_SIDE } from '@store/shared'

export const ARTWORK_ACCEPT =
  'image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf'

export function validateArtworkFile(file: File) {
  if (!file.size || file.size > MAX_ARTWORK_FILE_BYTES)
    throw new Error('请选择不超过16 MiB的图片或PDF文件')
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!pdf && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw new Error('支持PNG、JPG、WebP图片或PDF文件（使用第1页）')
  return pdf
}

function imageBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('无法处理这张图片，请换一张重试'))),
      'image/webp',
      0.9,
    )
  })
}

/** Normalize orientation and bound texture dimensions before sending pixels to the server. */
export async function prepareArtworkFile(file: File): Promise<Blob> {
  if (validateArtworkFile(file)) {
    const { openPdf, renderPage } = await import('../../recognition/pdf-extract.ts')
    const pdf = await openPdf(await file.arrayBuffer())
    let canvas: HTMLCanvasElement | undefined
    try {
      canvas = await renderPage(pdf, 1, MAX_ARTWORK_SIDE)
      return await imageBlob(canvas)
    } finally {
      if (canvas) canvas.width = canvas.height = 0
      await pdf.destroy()
    }
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('无法读取这张图片，请检查文件后重试')
  })
  const canvas = document.createElement('canvas')
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000)
      throw new Error('图片像素过大，请选择不超过4000万像素的图片')
    const ratio = Math.min(1, MAX_ARTWORK_SIDE / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器无法处理图片')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await imageBlob(canvas)
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}
