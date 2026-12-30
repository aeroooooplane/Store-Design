import * as THREE from 'three'
import { ledWidth, ledBand } from '@store/shared'
import type { LayoutItem } from '@store/shared'
import { acquireArtwork } from './model-artwork.ts'
import type { ScreenLoops } from './screen-loops.ts'

// One continuous set of UVs in unfolded face coordinates. A corner is a hard break
// in the geometry, never a second player. The 100 mm body stays inside the wall.
export function ledGeometry(item: LayoutItem, ratio?: number) {
  const led = item.led!,
    path = led.path,
    band = ledBand(path)
  const width = ledWidth(led),
    aspect = width / item.h
  const contain = (item.artwork?.fit ?? led.fit) === 'contain'
  const x = ratio ? Math.min(1, aspect / ratio) : 1,
    y = ratio ? Math.min(1, ratio / aspect) : 1
  const u = contain ? 1 / y : x,
    v = contain ? 1 / x : y
  const g = new THREE.PlaneGeometry(width, item.h, path.length - 1, 1)
  const pos = g.getAttribute('position'),
    uv = g.getAttribute('uv')
  const inset = ratio ? 0.004 : 0.0015
  const us = path.map((_, i) =>
    i === 1 && led.left ? led.left / led.columns : i / (path.length - 1),
  )
  for (let i = 0; i < path.length; i++) {
    const t = us[i]!,
      along = THREE.MathUtils.clamp(t, 0.5 - 0.5 / u, 0.5 + 0.5 / u)
    let j = 0
    while (j < path.length - 2 && us[j + 1]! < along) j++
    const k = (along - us[j]!) / (us[j + 1]! - us[j]!)
    const coord = (index: number, axis: 0 | 1) => {
      const p = path[index]![axis]
      return p + ((p - band[band.length - 1 - index]![axis]) * inset) / 0.1
    }
    const xp = THREE.MathUtils.lerp(coord(j, 0), coord(j + 1, 0), k) - item.cx
    const zp = THREE.MathUtils.lerp(coord(j, 1), coord(j + 1, 1), k) - item.cz
    for (const row of [0, 1]) {
      const idx = i + row * path.length
      pos.setXYZ(idx, xp, item.h * (0.5 + (0.5 - row) / Math.max(1, v)), zp)
      uv.setXY(idx, 0.5 + (along - 0.5) * u, 0.5 + (0.5 - row) * Math.min(1, v))
    }
  }
  g.computeVertexNormals()
  return g
}
export function ledMesh(item: LayoutItem, loops: ScreenLoops) {
  const width = ledWidth(item.led!),
    art = item.artwork
  const ratio = art ? art.width / art.height : width >= item.h ? 16 / 9 : 9 / 16
  const base = new THREE.Mesh(
    ledGeometry(item),
    new THREE.MeshBasicMaterial({ color: '#11141b', toneMapped: false }),
  )
  const plane = new THREE.Mesh(
    ledGeometry(item, ratio),
    new THREE.MeshBasicMaterial({ color: '#252d37', toneMapped: false }),
  )
  base.add(plane)
  base.userData['wallPicture'] = true
  const held = art ? acquireArtwork(art.fileId) : null
  const release = art ? null : loops.add(plane, true)
  let disposed = false
  const loaded = held?.ready.then((texture) => {
    if (disposed) return
    plane.material.color.set(0xffffff)
    plane.material.map = texture
    plane.material.needsUpdate = true
  })
  return {
    base,
    loaded,
    dispose: () => {
      disposed = true
      held?.release()
      release?.()
    },
  }
}
