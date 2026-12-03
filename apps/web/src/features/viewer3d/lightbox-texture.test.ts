import { it, expect, vi } from 'vitest'
vi.mock('../workbench/lightbox/canvas.ts', () => ({
  lightboxCanvas: vi.fn(async () => document.createElement('canvas')),
}))
import { acquireLightboxTexture } from './lightbox-texture.ts'
it('相同画面共享纹理，最后一个实例释放后销毁，重复释放不影响其他实例', async () => {
  const a = acquireLightboxTexture('x6', 1.7, 0.98),
    b = acquireLightboxTexture('x6', 1.7, 0.98)
  const t = await a.ready
  expect(await b.ready).toBe(t)
  const dispose = vi.spyOn(t, 'dispose')
  a.release()
  a.release()
  await Promise.resolve()
  expect(dispose).not.toHaveBeenCalled()
  b.release()
  await Promise.resolve()
  expect(dispose).toHaveBeenCalledTimes(1)
  const c = acquireLightboxTexture('x6', 1.7, 0.98)
  expect(await c.ready).not.toBe(t)
  c.release()
})
