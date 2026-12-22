import * as THREE from 'three'
import { SeamPlanner } from './wall-seam-plan.ts'
import type { DividedFace, SeamInput } from './wall-seam-plan.ts'

/** One batch for original walls, another for partitions that stay when the background is removed. */
function batch(material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
  mesh.raycast = () => {}
  mesh.frustumCulled = false
  mesh.visible = false
  return mesh
}
function update(mesh: ReturnType<typeof batch>, faces: DividedFace[], boundary: boolean) {
  let count = 0
  for (const face of faces) if (face.boundary === boundary) count += face.cuts.length
  mesh.visible = count > 0
  if (!count) return
  let position = mesh.geometry.getAttribute('position')
  if (!position || position.count < count * 6) {
    mesh.geometry.dispose()
    mesh.geometry = new THREE.BufferGeometry()
    position = new THREE.BufferAttribute(new Float32Array(Math.max(count, 16) * 18), 3).setUsage(
      THREE.DynamicDrawUsage,
    )
    mesh.geometry.setAttribute('position', position)
  }
  let vertex = 0
  for (const {
    a,
    tangent: [tx, tz],
    normal: [nx, nz],
    cuts,
    boundary: isRoom,
  } of faces) {
    if (isRoom !== boundary) continue
    for (const { at, bottom, top } of cuts) {
      // SI1 specifies 2 mm. Use the same fine visual stroke for SI2, not a fabrication allowance.
      const x = a[0] + tx * at + nx * 0.0006,
        z = a[1] + tz * at + nz * 0.0006
      const sign = tx * nz - tz * nx > 0 ? 1 : -1
      const dx = tx * sign * 0.001,
        dz = tz * sign * 0.001
      position.setXYZ(vertex++, x - dx, bottom, z - dz)
      position.setXYZ(vertex++, x + dx, bottom, z + dz)
      position.setXYZ(vertex++, x + dx, top, z + dz)
      position.setXYZ(vertex++, x - dx, bottom, z - dz)
      position.setXYZ(vertex++, x + dx, top, z + dz)
      position.setXYZ(vertex++, x - dx, top, z - dz)
    }
  }
  position.needsUpdate = true
  mesh.geometry.setDrawRange(0, vertex)
}

export class WallSeamLayer {
  readonly group = new THREE.Group()
  private material = new THREE.MeshBasicMaterial({
    color: 0x121212,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  readonly boundary = batch(this.material)
  private partitions = batch(this.material)
  private planner = new SeamPlanner()
  private input: SeamInput | undefined
  private previous: DividedFace[] = []
  private report: ((message: string) => void) | undefined
  private pending = false
  constructor() {
    this.group.add(this.boundary, this.partitions)
  }
  set(input: SeamInput | undefined, report: (message: string) => void) {
    this.input = input
    this.report = report
    this.pending = true
  }
  flush(recheck = false) {
    if (!recheck && !this.pending) return
    this.pending = false
    if (!this.input) {
      this.boundary.visible = this.partitions.visible = false
      this.previous = []
      this.report?.('')
      return
    }
    const faces = this.planner.plan(this.input, recheck)
    if (faces === this.previous) return
    for (const boundary of [true, false]) {
      if (
        faces.length === this.previous.length &&
        !faces.some(
          (face, i) =>
            face !== this.previous[i] &&
            (face.boundary === boundary || this.previous[i]?.boundary === boundary),
        )
      )
        continue
      update(boundary ? this.boundary : this.partitions, faces, boundary)
    }
    this.previous = faces
    const warnings = faces.filter((f) => f.review).map((f) => f.label)
    this.report?.(
      warnings.length ? '墙面分缝需复核（窄板、板幅或模组冲突） · ' + warnings.join('、') : '',
    )
  }
  dispose() {
    this.boundary.geometry.dispose()
    this.partitions.geometry.dispose()
    this.material.dispose()
  }
}
