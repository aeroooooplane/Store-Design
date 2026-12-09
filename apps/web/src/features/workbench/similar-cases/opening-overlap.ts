import type { Point } from '@store/shared'

interface Span {
  a: Point
  b: Point
}

// Coordinates are fractions of the aligned bounding box on each axis. The tolerance
// absorbs drawing offsets, including a storefront recorded slightly inside the lease line.
const normalTolerance = 0.12
const parallelCosine = 0.94
const minimumCoverage = 0.72

function coveredLength(span: Span, length: number, others: Span[]) {
  const ux = (span.b[0] - span.a[0]) / length
  const uy = (span.b[1] - span.a[1]) / length
  const along = ([x, y]: Point) => (x - span.a[0]) * ux + (y - span.a[1]) * uy
  const normal = ([x, y]: Point) => (y - span.a[1]) * ux - (x - span.a[0]) * uy
  const intervals: [number, number][] = []
  for (const { a, b } of others) {
    const start = along(a)
    const end = along(b)
    const lineLength = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (Math.abs(end - start) < lineLength * parallelCosine) continue
    if (Math.max(Math.abs(normal(a)), Math.abs(normal(b))) > normalTolerance) continue
    const low = Math.max(0, Math.min(start, end))
    const high = Math.min(length, Math.max(start, end))
    if (low < high) intervals.push([low, high])
  }
  let covered = 0
  let end = 0
  for (const [low, high] of intervals.sort((a, b) => a[0] - b[0])) {
    covered += Math.max(0, high - Math.max(end, low))
    end = Math.max(high, end)
  }
  return covered
}

function coverage(spans: Span[], others: Span[]) {
  let total = 0
  let covered = 0
  for (const span of spans) {
    const length = Math.hypot(span.b[0] - span.a[0], span.b[1] - span.a[1])
    if (length < 1e-6) continue
    const overlap = coveredLength(span, length, others)
    // Even when the frontage is very long, an extra open side must have a counterpart.
    if (length >= 0.1 && overlap < length * 0.18) return 0
    total += length
    covered += overlap
  }
  return total ? covered / total : 0
}

export function matchingOpeningCoverage(current: Span[], example: Span[]): number | null {
  if (!current.length && !example.length) return 1
  const score = Math.min(coverage(current, example), coverage(example, current))
  return score >= minimumCoverage ? score : null
}
