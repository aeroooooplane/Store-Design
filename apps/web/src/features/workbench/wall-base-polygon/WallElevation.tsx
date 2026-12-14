import type { Point } from '@store/shared'
import { mToMm } from '@store/shared'

export function WallElevation({
  points,
  height,
  ceiling,
  color,
  name,
}: {
  points: readonly Point[]
  height: number
  ceiling: number
  color: string
  name: string
}) {
  const p = points.map(([x, z]) => [0.86 * x - 0.55 * z, 0.32 * x + 0.5 * z] as const)
  const xs = p.map((a) => a[0]),
    ys = p.map((a) => a[1])
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys)
  const scale = Math.min(236 / (right - left), 122 / (bottom - top + Math.max(height, ceiling)))
  const base = p.map(
    ([x, y]) => [130 + (x - (right + left) / 2) * scale, 136 + (y - bottom) * scale] as const,
  )
  const cap = base.map(([x, y]) => [x, y - height * scale] as const)
  const faces = base
    .map((a, i) => ({ a, b: base[(i + 1) % p.length]!, i }))
    .filter(({ a, b }) => a[0] > b[0])
    .sort((a, b) => a.a[1] + a.b[1] - b.a[1] - b.b[1])
  return (
    <div className="wall-elevation">
      <div>
        <strong>立面预览</strong>
        <span>层高 {mToMm(ceiling)} mm</span>
      </div>
      <svg
        viewBox="0 0 260 150"
        aria-hidden="true"
        fill={color}
        stroke="currentColor"
        strokeOpacity=".18"
      >
        <path d={`M10 ${136 - ceiling * scale}h240 M10 136h240`} strokeDasharray="4 4" />
        {faces.map(({ a, b, i }) => {
          const polygon = [a, b, cap[(i + 1) % p.length], cap[i]].join(' ')
          return (
            <g key={i}>
              <polygon points={polygon} />
              <polygon points={polygon} fill={a[1] > b[1] ? '#0002' : '#fff1'} />
            </g>
          )
        })}
        <polygon points={cap.join(' ')} />
        <polygon points={cap.join(' ')} fill="#fff4" />
      </svg>
      <div>
        <span>{name}</span>
        <span>
          {mToMm(height) === mToMm(ceiling) ? '通高' : height > ceiling ? '超高' : '矮墙'} ·{' '}
          {mToMm(height)} mm
        </span>
      </div>
    </div>
  )
}
