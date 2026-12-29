export type Axis = 'width' | 'height'
export type Measurement = { axis: Axis; mm: number } | { axis: 'both'; width: number; height: number }
export const limits = { width: { min: 500, max: 12000 }, height: { min: 500, max: 8000 } }
export const initialMeasurement: Measurement = { axis: 'width', mm: 3000 }

/** The measured dimension is exact. Only round the inferred dimension. */
export function measuredWall(axis: Axis, mm: number, aspect: number) {
  if (!Number.isInteger(mm) || !Number.isFinite(aspect) || aspect <= 0) return null
  const width = axis === 'width' ? mm : Math.round(mm * aspect)
  const height = axis === 'height' ? mm : Math.round(mm / aspect)
  if (width < limits.width.min || width > limits.width.max || height < limits.height.min || height > limits.height.max) return null
  return { width, height }
}

/** Keep the known side fixed during corner edits. Flag a limited preview rather than implying an exact fit. */
export function photoSize(measurement: Measurement, aspect: number) {
  if (measurement.axis === 'both') return { width: measurement.width, height: measurement.height, limited: false }
  const { axis, mm } = measurement
  const size = measuredWall(axis, mm, aspect)
  if (size) return { ...size, limited: false }
  return {
    width: axis === 'width' ? mm : mm * aspect > limits.width.max ? limits.width.max : limits.width.min,
    height: axis === 'height' ? mm : mm / aspect > limits.height.max ? limits.height.max : limits.height.min,
    limited: true,
  }
}

/** A length the visitor knows, marked on the wall: its two ends as shares of the marked wall (0 to 1, from the top left). */
export type WallMark = { a: [number, number]; b: [number, number]; mm: number }
export const markLimits = { min: 100, max: 12000 }

/** The wall's width from one known length on it, in any direction. Null when the two ends are too close or off the wall. */
export function widthFromMark({ a, b, mm }: WallMark, aspect: number): number | null {
  if (![...a, ...b, mm, aspect].every(Number.isFinite) || mm <= 0 || aspect <= 0) return null
  if ([...a, ...b].some((v) => v < -1 || v > 2)) return null
  // In wall widths: a share of the height is worth 1 / aspect of a share of the width.
  const length = Math.hypot(b[0] - a[0], (b[1] - a[1]) / aspect)
  return length < 0.02 ? null : Math.round(mm / length)
}
