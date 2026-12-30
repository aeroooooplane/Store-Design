import * as THREE from 'three'

type Face = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
type Direction = 'landscape' | 'portrait'

/** Each visible orientation gets one decoder and one GPU texture per viewport. */
class Clip {
  readonly video = document.createElement('video')
  readonly texture = new THREE.VideoTexture(this.video)
  readonly material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false })
  private poster: THREE.CanvasTexture | null = null
  still() {
    if (!this.poster) {
      const canvas = document.createElement('canvas')
      canvas.width = this.video.videoWidth
      canvas.height = this.video.videoHeight
      canvas.getContext('2d')?.drawImage(this.video, 0, 0)
      this.poster = new THREE.CanvasTexture(canvas)
      this.poster.colorSpace = THREE.SRGBColorSpace
    }
    return this.poster
  }
  private failed = false
  private readonly fail: () => void

  constructor(direction: Direction, redraw: () => void) {
    const { video } = this
    this.texture.colorSpace = THREE.SRGBColorSpace
    video.muted = true
    video.loop = true
    video.playsInline = true
    const fail = () => {
      if (this.failed) return
      this.failed = true
      redraw()
    }
    video.onerror = fail
    this.fail = fail
    video.onplaying = video.onloadeddata = redraw
    video.src = import.meta.env.BASE_URL + 'screen-loops/' + direction + '.mp4'
  }

  show(visible: boolean) {
    const { video } = this
    if (!visible || this.failed) {
      if (!video.paused) video.pause()
      return false
    }
    if (video.paused) {
      void video.play().catch((error: unknown) => {
        // An off-screen pause can interrupt play() before the first frame arrives.
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          this.fail()
        }
      })
    }
    return video.readyState >= video.HAVE_CURRENT_DATA
  }

  dispose() {
    this.failed = true
    this.video.onerror = this.video.onplaying = this.video.onloadeddata = null
    this.video.pause()
    this.poster?.dispose()
    this.texture.dispose()
    this.material.dispose()
    this.video.removeAttribute('src')
    this.video.load()
  }
}

export class ScreenLoops {
  private readonly faces = new Map<Face, { direction: Direction; geometry: THREE.PlaneGeometry }>()
  private readonly clips = new Map<Direction, Clip>()
  private readonly frustum = new THREE.Frustum()
  private readonly projection = new THREE.Matrix4()
  private readonly normal = new THREE.Vector3()
  private readonly eye = new THREE.Vector3()
  private inView = true
  private observer?: IntersectionObserver
  private timer = 0

  private readonly canvas: HTMLCanvasElement
  private readonly redraw: () => void

  constructor(canvas: HTMLCanvasElement, redraw: () => void) {
    this.canvas = canvas
    this.redraw = redraw
  }

  add(face: Face, continuous = false) {
    const { width, height } = face.geometry.parameters
    const direction = height > width ? 'portrait' : 'landscape'
    // Authored UVs can be rotated, wrapped or cropped. Video uses its own upright plane.
    const geometry = continuous ? face.geometry : new THREE.PlaneGeometry(width, height)
    this.faces.set(face, { direction, geometry })
    if (this.faces.size === 1) {
      document.addEventListener('visibilitychange', this.visibility)
      if (typeof IntersectionObserver !== 'undefined') {
        this.observer = new IntersectionObserver(([entry]) => {
          this.inView = !!entry?.isIntersecting
          this.visibility()
        })
        this.observer.observe(this.canvas)
      }
    }
    return () => {
      if (!this.faces.delete(face)) return
      if (!continuous) geometry.dispose()
      if (![...this.faces.values()].some((f) => f.direction === direction)) {
        this.clips.get(direction)?.dispose()
        this.clips.delete(direction)
      }
      if (!this.faces.size) {
        this.stopTimer()
        this.observer?.disconnect()
        document.removeEventListener('visibilitychange', this.visibility)
      }
    }
  }

  private stopTimer() {
    window.clearTimeout(this.timer)
    this.timer = 0
  }

  private readonly visibility = () => {
    if (document.hidden || !this.inView) {
      this.stopTimer()
      for (const clip of this.clips.values()) clip.show(false)
    } else if (this.faces.size) this.redraw()
  }

  /** Substitute only during live drawing. Saved views always get the original still. */
  draw(camera: THREE.PerspectiveCamera, render: () => void) {
    if (!this.faces.size || document.hidden || !this.inView) return render()
    const started = performance.now()
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    const visible = new Set<Direction>()
    const restore: Array<() => void> = []
    try {
      for (const [face, { direction, geometry }] of this.faces) {
        face.updateWorldMatrix(true, false)
        if (!face.visible || !this.frustum.intersectsObject(face)) continue
        this.normal.setFromMatrixColumn(face.matrixWorld, 2)
        this.eye.setFromMatrixPosition(face.matrixWorld).sub(camera.position)
        if (geometry !== face.geometry && this.eye.dot(this.normal) >= 0) continue
        visible.add(direction)
        let clip = this.clips.get(direction)
        if (!clip) {
          clip = new Clip(direction, this.redraw)
          this.clips.set(direction, clip)
        }
        if (!clip.show(true)) continue
        if (geometry === face.geometry && !face.material.map) {
          face.material.map = clip.still()
          face.material.color.set(0xffffff)
          face.material.needsUpdate = true
        }
        const original = face.geometry,
          material = face.material
        restore.push(() => {
          face.geometry = original
          face.material = material
        })
        face.geometry = geometry
        face.material = clip.material
      }
      for (const [direction, clip] of this.clips) if (!visible.has(direction)) clip.show(false)
      render()
    } finally {
      for (const reset of restore) reset()
    }
    // A single redraw for both orientations. Back off when a complex scene draws slowly.
    this.stopTimer()
    if (restore.length) {
      const cost = performance.now() - started
      this.timer = window.setTimeout(this.redraw, Math.max(100 - cost, cost * 2))
    }
  }
}
