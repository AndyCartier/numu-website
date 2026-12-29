import type { Heightfield, SizeSpec } from '@/lib/tile-designer/types'
import { gridOrigin, tileBounds, tileOutline } from '@/lib/tile-designer/geometry'
import { PACK_COPY } from '@/lib/tile-designer/copyRound2'

export default function Dimensions({ size, field, depth }: { size: SizeSpec; field: Heightfield; depth: number }) {
  const { widthMm, heightMm } = tileBounds(size)
  const scale = Math.min(432 / widthMm, 240 / heightMm)
  const w = widthMm * scale, h = heightMm * scale
  const x = (640 - w) / 2, y = 52 + (240 - h) / 2
  const points = tileOutline(size).map(([a, b]) => [320 + a * scale, 172 - b * scale].join(',')).join(' ')

  // A true section through the highest point, at the same scale as the plan.
  const { nx, cellMm, data, mask } = field
  const row = Math.floor(data.indexOf(depth) / nx)
  const { x0, y0 } = gridOrigin(field)
  const cut = 172 - (y0 + row * cellMm) * scale
  const profile: [number, number][] = []
  for (let i = 0; i < nx; i++) {
    const k = row * nx + i
    if (mask[k]) profile.push([320 + (x0 + i * cellMm) * scale, 362 - data[k] * scale])
  }
  const left = profile[0]?.[0] ?? x, right = profile.at(-1)?.[0] ?? x + w
  const hex = size.outline === 'hexagon'
  return (
    <svg viewBox="0 0 640 390" role="img" aria-label={PACK_COPY.drawing} className="tds-drawing">
      <g fill="none" stroke="currentColor">
        <polygon points={points} strokeWidth="1.6" />
        <path d={`M${left} ${cut}H${right}`} strokeDasharray="5 5" />
        <path d={`M${left} 362 L${profile.join(' ')} L${right} 362 Z`} fill="#e8dfcd" strokeWidth="1.4" />
        {!hex && <path d={`M${x} ${y - 6}v-30 m0 8h${w} m0 -8v30`} />}
        <path d={`M${hex ? 320 + w / 4 : x + w + 6} ${y}H${x + w + 36} m-8 0v${h} m8 0H${hex ? 320 + w / 4 : x + w + 6}`} />
      </g>
      <g fill="currentColor" textAnchor="middle" fontSize="18">
        {!hex && <text x="320" y={y - 36}>{widthMm} mm</text>}
        <text transform={`translate(${x + w + 50} 172) rotate(-90)`}>{heightMm} mm</text>
        <text x={right + 12} y="365" textAnchor="start">{depth.toFixed(1)} mm</text>
      </g>
    </svg>
  )
}
