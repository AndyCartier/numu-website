'use client'

import { useEffect, useRef } from 'react'

const SIZE = 132
/** Width of the photo region shown, in photo pixels. */
const REGION = 90

/**
 * Round magnifier shown while a corner is dragged. It sits above the finger (or below when near the top)
 * so the finger never hides it.
 */
export default function Loupe({
  source,
  x,
  y,
  photoW,
  photoH,
}: {
  source: HTMLCanvasElement | null
  /** Corner position in photo pixels. */
  x: number
  y: number
  photoW: number
  photoH: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = ref.current
    if (!c || !source) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const px = SIZE * 2
    ctx.fillStyle = '#1a1714'
    ctx.fillRect(0, 0, px, px)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, x - REGION / 2, y - REGION / 2, REGION, REGION, 0, 0, px, px)
  }, [source, x, y])

  const nearTop = y / photoH < 0.3
  const leftPct = (x / photoW) * 100
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-30"
      style={{
        left: `clamp(${SIZE / 2 + 4}px, ${leftPct}%, calc(100% - ${SIZE / 2 + 4}px))`,
        top: `${(y / photoH) * 100}%`,
        width: SIZE,
        height: SIZE,
        transform: nearTop ? 'translate(-50%, 44px)' : `translate(-50%, calc(-100% - 44px))`,
      }}
    >
      <canvas
        ref={ref}
        width={SIZE * 2}
        height={SIZE * 2}
        className="block h-full w-full rounded-full border-2 border-[#f5f1e8]"
        style={{ boxShadow: '0 0 0 1px #1a1714' }}
      />
      <span className="absolute left-1/2 top-1/2 block h-4 w-4 -translate-x-1/2 -translate-y-1/2">
        <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-[#f5f1e8] mix-blend-difference" />
        <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-[#f5f1e8] mix-blend-difference" />
      </span>
    </div>
  )
}
