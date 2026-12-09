import type { Point, SimilarCaseShell } from '@store/shared'

interface Frontage {
  axis: Point
  width: number
  depth: number
  proportion: 'wide' | 'deep' | 'square'
}

const parallel = 0.94
const dominantShare = 0.6
const squareAllowance = 1.01

function dot([x, y]: Point, [u, v]: Point) {
  return x * u + y * v
}

function projectionSpan(boundary: Point[], axis: Point) {
  const projected = boundary.map((point) => dot(point, axis))
  return Math.max(...projected) - Math.min(...projected)
}

export function measureFrontage(shell: SimilarCaseShell): Frontage | null {
  const directions = (shell.openings ?? []).flatMap(({ a, b }) => {
    const x = b[0] - a[0]
    const y = b[1] - a[1]
    const length = Math.hypot(x, y)
    if (length < 1e-6) return []
    return [{ length, axis: [x / length, y / length] as Point }]
  })
  const total = directions.reduce((sum, { length }) => sum + length, 0)
  let best: { support: number; axis: Point } | undefined
  for (const direction of directions) {
    let support = 0
    let x = 0
    let y = 0
    for (const candidate of directions) {
      const alignment = dot(direction.axis, candidate.axis)
      if (Math.abs(alignment) < parallel) continue
      support += candidate.length
      const signedLength = Math.sign(alignment) * candidate.length
      x += candidate.axis[0] * signedLength
      y += candidate.axis[1] * signedLength
    }
    if (best && best.support >= support) continue
    const length = Math.hypot(x, y)
    best = { support, axis: [x / length, y / length] }
  }
  // Several comparably open sides do not establish a single storefront direction.
  if (!best || best.support < total * dominantShare) return null
  const width = projectionSpan(shell.boundary, best.axis)
  const depth = projectionSpan(shell.boundary, [-best.axis[1], best.axis[0]])
  const proportion =
    width > depth * squareAllowance ? 'wide' : depth > width * squareAllowance ? 'deep' : 'square'
  return { axis: best.axis, width, depth, proportion }
}

export function sameFrontageDirection(a: Point, b: Point) {
  return Math.abs(dot(a, b)) >= parallel
}
