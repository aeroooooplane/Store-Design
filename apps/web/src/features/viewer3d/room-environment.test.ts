import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { Blob as NodeBlob } from 'node:buffer'
import { DecompressionStream } from 'node:stream/web'
import * as THREE from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const packed = new Uint8Array(
  readFileSync(resolve('src/features/viewer3d/room-environment.bin.gz')),
)
const body = (bytes: Uint8Array) => new Response(Uint8Array.from(bytes))
const hash = (data: Uint16Array) =>
  createHash('sha256')
    .update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    .digest('hex')
beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('DecompressionStream', DecompressionStream)
})
afterEach(() => vi.unstubAllGlobals())
it('实际PMREM资源可解包为有效线性RGBA16F，并为各场景分配独立纹理', async () => {
  const fetch = vi.fn(() => Promise.resolve(body(packed)))
  vi.stubGlobal('fetch', fetch)
  const { loadRoomEnvironment } = await import('./room-environment.ts')
  const a = await loadRoomEnvironment(),
    b = await loadRoomEnvironment()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(a === b).toBe(false)
  expect(a.image.data).toBe(b.image.data)
  expect([a.image.width, a.image.height]).toEqual([768, 1024])
  expect(a.type).toBe(THREE.HalfFloatType)
  expect(a.mapping).toBe(THREE.CubeUVReflectionMapping)
  expect(a.colorSpace).toBe(THREE.LinearSRGBColorSpace)
  const pixels = a.image.data as Uint16Array
  expect(pixels).toHaveLength(768 * 1024 * 4)
  let max = 0,
    invalid = 0
  for (let i = 0; i < pixels.length; i++) {
    const word = pixels[i]!
    // Classify the actual half-float words without millions of instrumented module calls.
    if ((word & 0x7c00) === 0x7c00 || ((word & 0x8000) !== 0 && (word & 0x7fff) !== 0)) invalid++
    if (i % 4 !== 3) max = Math.max(max, word)
  }
  expect(invalid).toBe(0)
  expect(max).toBeGreaterThan(0x3c00)
  a.dispose()
  expect(b.image.data).toHaveLength(768 * 1024 * 4)
  b.dispose()
})
it('浏览器已自动解压与原始gzip响应解码结果一致', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(body(packed))),
  )
  const compressed = await (await import('./room-environment.ts')).loadRoomEnvironment()
  const expected = hash(compressed.image.data as Uint16Array)
  vi.resetModules()
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(body(gunzipSync(packed)))),
  )
  const plain = await (await import('./room-environment.ts')).loadRoomEnvironment()
  expect(hash(plain.image.data as Uint16Array)).toBe(expected)
  compressed.dispose()
  plain.dispose()
})
it('资源失败不会永久污染缓存，重试成功；错误尺寸不会被当作环境光', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(body(packed))
  vi.stubGlobal('fetch', fetch)
  const { loadRoomEnvironment } = await import('./room-environment.ts')
  await expect(loadRoomEnvironment()).rejects.toThrow('三维环境光纹理加载失败')
  const texture = await loadRoomEnvironment()
  expect(fetch).toHaveBeenCalledTimes(2)
  texture.dispose()
  vi.resetModules()
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(body(new Uint8Array(8)))),
  )
  await expect((await import('./room-environment.ts')).loadRoomEnvironment()).rejects.toThrow(
    '三维环境光纹理尺寸不符',
  )
})
