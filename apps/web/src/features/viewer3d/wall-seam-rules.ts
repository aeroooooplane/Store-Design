import type { SiStyle } from '@store/shared'

/** All distances are metres along one continuous finished face. */
export interface Panel {
  kind: 'cabinet' | 'display' | 'leica' | 'brand'
  start: number
  end: number
  bottom: number
  top: number
}
export interface Seam {
  at: number
  bottom: number
  top: number
}
const EPS = 0.001
const pitch = 1.2
const sheet = 1.22

export function divideWall(si: SiStyle, width: number, height: number, modules: readonly Panel[]) {
  const cuts: Seam[] = []
  let review = false
  // SI1 steel detailing is reserved for a standalone brand wall. Mixed walls follow the equipment.
  const feature =
    si === 'SI1.0'
      ? modules.length > 0 && modules.every((m) => m.kind === 'brand')
      : modules.some((m) => m.kind === 'brand')
  const middle = width / 2
  const add = (at: number, bottom = 0, top = height) => {
    if (at > EPS && at < width - EPS && top - bottom > EPS) cuts.push({ at, bottom, top })
  }
  if (si === 'SI1.0' && feature) {
    // 04.5.6: 200 mm microcement returns and one central 1450 mm steel panel.
    if (width < 1.85 - EPS) return { cuts, review: true }
    for (const sign of [-1, 1]) {
      add(middle + sign * 0.725)
      if (width > 1.85 + EPS) add(middle + sign * (middle - 0.2))
    }
  } else {
    const fill = (a: number, b: number) => {
      const count = Math.ceil((b - a - EPS) / pitch)
      for (let i = 1; i < count; i++) add(a + ((b - a) * i) / count)
    }
    // Both styles use the SI2 C09 module rules. Keep module spans free of generic infill. Their own rules govern above/below.
    const zones = modules
      .filter((m) => m.kind !== 'brand')
      .map((m) => {
        if (m.kind !== 'leica') return { ...m }
        const centre = (m.start + m.end) / 2
        const half = m.end - m.start <= pitch + EPS ? pitch / 2 : pitch
        return { ...m, start: centre - half, end: centre + half }
      })
      .sort((a, b) => a.start - b.start)
    if (feature) {
      if (width < 2 * pitch - EPS || height > 3.5 + EPS) review = true
      for (let step = 0; step < middle - EPS; step += pitch) {
        for (const sign of step === 0 ? [1] : [-1, 1]) {
          const at = middle + step * sign
          if (!zones.some((z) => at > z.start + EPS && at < z.end - EPS)) add(at)
        }
      }
    }
    let cursor = 0
    for (const z of zones) {
      if (z.start < cursor - EPS || z.end > width + EPS) review = true
      if (!feature) fill(cursor, z.start)
      add(z.start)
      add(z.end)
      const centre = (z.start + z.end) / 2
      const span = z.end - z.start
      if (z.kind === 'cabinet' && span >= 3.55) add(centre, z.top)
      if (z.kind === 'display' && span > sheet + EPS) {
        add(centre, 0, z.bottom)
        if (span > sheet * 2 + EPS) review = true
      }
      if (z.kind === 'leica' && span > pitch + EPS) add(centre)
      cursor = Math.max(cursor, z.end)
    }
    if (!feature) fill(cursor, width)
  }
  // Clip even in legacy layouts where several modules share an elevation.
  const result: Seam[] = []
  let prev = 0
  for (const cut of cuts.sort((a, b) => a.at - b.at)) {
    if (cut.at - prev <= EPS) continue
    // A design warning only, not an SI minimum.
    if (cut.at - prev < 0.1 - EPS || width - cut.at < 0.1 - EPS) review = true
    prev = cut.at
    let parts = [cut]
    for (const m of modules) {
      if (m.kind === 'brand' || cut.at <= m.start + EPS || cut.at >= m.end - EPS) continue
      parts = parts.flatMap((p) => {
        if (p.top <= m.bottom || p.bottom >= m.top) return [p]
        return [
          { ...p, top: m.bottom },
          { ...p, bottom: m.top },
        ].filter((s) => s.top - s.bottom > EPS)
      })
    }
    result.push(...parts)
  }
  return { cuts: result, review }
}
