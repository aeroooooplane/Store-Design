import * as THREE from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { ScreenLoops } from './screen-loops.ts'

function setup() {
  vi.useFakeTimers()
  const videos = new Set<HTMLVideoElement>()
  vi.spyOn(HTMLVideoElement.prototype, 'play').mockImplementation(function (
    this: HTMLVideoElement,
  ) {
    videos.add(this)
    Object.defineProperty(this, 'paused', { configurable: true, value: false })
    Object.defineProperty(this, 'readyState', { configurable: true, value: 4 })
    return Promise.resolve()
  })
  vi.spyOn(HTMLVideoElement.prototype, 'pause').mockImplementation(function (
    this: HTMLVideoElement,
  ) {
    Object.defineProperty(this, 'paused', { configurable: true, value: true })
  })
  vi.spyOn(HTMLVideoElement.prototype, 'load').mockImplementation(() => undefined)
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100)
  camera.position.z = 3
  const redraw = vi.fn()
  const loops = new ScreenLoops(document.createElement('canvas'), redraw)
  const make = (w: number, h: number) =>
    new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial())
  return { camera, redraw, loops, videos, make }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('同方向共用一份纹理，两种方向只安排一次重绘，删除最后一台才释放', () => {
  const { camera, redraw, loops, videos, make } = setup()
  const a = make(1.6, 0.9),
    b = make(1.4, 0.8),
    c = make(0.9, 1.6)
  const releaseA = loops.add(a),
    releaseB = loops.add(b),
    releaseC = loops.add(c)
  const original = a.geometry,
    still = a.material
  expect(videos.size).toBe(0)
  loops.draw(camera, () => {
    expect(a.material.map).toBeInstanceOf(THREE.VideoTexture)
    expect(a.material.map).toBe(b.material.map)
    expect(c.material.map).not.toBe(b.material.map)
  })
  expect(a.geometry).toBe(original)
  expect(a.material).toBe(still)
  expect([...videos].map((v) => v.src.split('/').at(-1))).toEqual(['landscape.mp4', 'portrait.mp4'])
  expect([...videos].every((v) => v.loop && v.muted && v.playsInline)).toBe(true)
  vi.advanceTimersByTime(150)
  expect(redraw).toHaveBeenCalledTimes(1)
  releaseA()
  expect([...videos].some((v) => v.paused)).toBe(false)
  releaseB()
  expect([...videos].filter((v) => v.paused)).toHaveLength(1)
  releaseC()
  expect([...videos].every((v) => v.paused && !v.getAttribute('src'))).toBe(true)
})

it('背向和视野外不加载，离开视野暂停，解码失败回到原画面', () => {
  const { camera, redraw, loops, videos, make } = setup()
  const face = make(1.6, 0.9)
  const release = loops.add(face),
    still = face.material
  face.rotation.y = Math.PI
  loops.draw(camera, vi.fn())
  face.rotation.y = 0
  face.position.x = 15
  loops.draw(camera, vi.fn())
  expect(videos.size).toBe(0)
  face.position.x = 0
  loops.draw(camera, () => expect(face.material).not.toBe(still))
  const video = [...videos][0]!
  face.rotation.y = Math.PI
  loops.draw(camera, vi.fn())
  expect(video.paused).toBe(true)
  redraw.mockClear()
  vi.advanceTimersByTime(500)
  expect(redraw).not.toHaveBeenCalled()
  face.rotation.y = 0
  loops.draw(camera, vi.fn())
  expect(video.paused).toBe(false)
  video.dispatchEvent(new Event('error'))
  loops.draw(camera, () => expect(face.material).toBe(still))
  redraw.mockClear()
  vi.advanceTimersByTime(500)
  expect(redraw).not.toHaveBeenCalled()
  release()
})
