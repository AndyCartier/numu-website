/**
 * Tile designer: internal mould check, measured on the actual heightfield (never shown to the visitor).
 *
 * What is measured:
 * - maxDepthMm: highest point above the flat base face.
 * - minDraftDeg: 90 degrees minus the steepest wall angle from the base plane (central differences).
 * - minConvexRadiusMm / minConcaveRadiusMm: principal curvatures of the surface z = h(x, y) from the
 *   Hessian with the slope correction (shape operator). Flat areas give infinite radius and drop out.
 * - minFeatureMm and the relief to width rule: cross-sections through every crest and every valley
 *   (see measureFeatures). Width is taken at half the feature's own relief.
 * - edgeRadiusMm: outer corner radius of the outline, and the concave radius measured along the inward
 *   normal where the relief rises from the flat border.
 * - flat border: everything within the selected frame of the outline must be at height 0.
 */
import { outlineSignedDistance, gridOrigin } from './outline'
import { clampBorderMm, FRAME_FADE_MM, MOULD } from './limits'
import type { Heightfield, MouldReport, ShapeSpec, SizeSpec } from './types'

export type FeatureStats = {
  /** Narrowest raised feature or groove, at half height. Infinity if none. */
  minFeatureMm: number
  /** Largest relief / width found (must be <= MOULD.maxDepthToWidth). */
  worstRatio: number
  /** Number of cross-section measurements taken. */
  features: number
  /** Node index and kind of the narrowest measurement, for debugging. */
  minAt: number
  minKind: string
}

/**
 * Feature widths at half height plus the relief to width ratio, measured on cross-sections.
 *
 * Every crest node (highest point of the surface along one of four grid directions, with little slope
 * across that direction) starts a cross-section. Marching both ways finds the valley floor on each side;
 * the feature sits on the higher of the two, so relief P = crest - that floor, and the width is measured
 * where the profile crosses half height (linear interpolation between nodes). Grooves are measured the
 * same way on the inverted surface. Flat plateaus are skipped (their shoulders carry the measurement),
 * and so are saddles (a pass between two higher masses is not a feature of its own).
 * Features under minProm mm of relief are ignored. The width rule applies from minPromWidth mm of relief:
 * shallower undulations are surface modelling rather than features (their relief to width ratio is still checked).
 */
export function measureFeatures(
  data: Float32Array,
  nx: number,
  ny: number,
  c: number,
  mask: Uint8Array,
  dIn: Float32Array,
  minProm = 1,
  minPromWidth = 2,
  flush = false,
): FeatureStats {
  let minW = Infinity
  let worst = 0
  let count = 0
  let minAt = -1
  let minKind = ''
  const maxSteps = Math.ceil(140 / c)
  const prof0 = new Float64Array(maxSteps + 2)
  const prof1 = new Float64Array(maxSteps + 2)
  const DX = [1, 0, 1, 1]
  const DY = [0, 1, 1, -1]
  for (let si = 0; si < 2; si++) {
    const sign = si === 0 ? 1 : -1
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i
        if (!mask[k] || dIn[k] < (flush ? -1e-6 : 0.5 * c)) continue
        const h0 = sign * data[k]
        for (let d = 0; d < 4; d++) {
          const dx = DX[d]
          const dy = DY[d]
          const ka = k + dy * nx + dx
          const kb = k - dy * nx - dx
          if (!mask[ka] || !mask[kb]) continue
          const a = sign * data[ka]
          const b = sign * data[kb]
          if (a > h0 + 1e-4 || b > h0 + 1e-4) continue
          if (a > h0 - 1e-3 && b > h0 - 1e-3) continue
          const len = d < 2 ? 1 : Math.SQRT2
          const gx = (sign * (data[k + 1] - data[k - 1])) / (2 * c)
          const gy = (sign * (data[k + nx] - data[k - nx])) / (2 * c)
          const gAcross = Math.abs((-dy * gx + dx * gy) / len)
          const step = len * c
          // March both ways, stopping once the profile clearly rises again.
          let n0 = 0
          let n1 = 0
          let fl0 = h0
          let fl1 = h0
          for (let side = 0; side < 2; side++) {
            const sx = side === 0 ? dx : -dx
            const sy = side === 0 ? dy : -dy
            const pr = side === 0 ? prof0 : prof1
            let mn = h0
            let n = 0
            pr[n++] = h0
            let ii = i
            let jj = j
            for (let t = 1; t <= maxSteps; t++) {
              ii += sx
              jj += sy
              if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) break
              const kk = jj * nx + ii
              if (!mask[kk]) break
              const v = sign * data[kk]
              if (v > mn + 0.3) break
              pr[n++] = v
              if (v < mn) mn = v
            }
            if (side === 0) {
              n0 = n
              fl0 = mn
            } else {
              n1 = n
              fl1 = mn
            }
          }
          const base = Math.max(fl0, fl1)
          const P = h0 - base
          if (P < minProm) continue
          const mid = h0 - P / 2
          let width = 0
          for (let side = 0; side < 2 && width >= 0; side++) {
            const pr = side === 0 ? prof0 : prof1
            const n = side === 0 ? n0 : n1
            let dist = -1
            for (let t = 1; t < n; t++) {
              if (pr[t] <= mid) {
                const f = (pr[t - 1] - mid) / Math.max(1e-9, pr[t - 1] - pr[t])
                dist = (t - 1 + f) * step
                break
              }
            }
            width = dist < 0 ? -1 : width + dist
          }
          if (width <= 0) continue
          // Slope along the crest must be small against the feature's own steepness (a real crest, not a
          // flank). Scale free, so a design and any vertical scaling of it measure the same sections.
          if (gAcross * width > 0.6 * P) continue
          // Saddle test: does the surface rise well above the crest on both sides along the crest line?
          const reach = Math.ceil((2 * width) / step) + 2
          let upA = -Infinity
          let upB = -Infinity
          for (let t = 1; t <= reach; t++) {
            const ia = i - dy * t
            const ja = j + dx * t
            const ib = i + dy * t
            const jb = j - dx * t
            if (ia >= 0 && ja >= 0 && ia < nx && ja < ny && mask[ja * nx + ia]) upA = Math.max(upA, sign * data[ja * nx + ia])
            if (ib >= 0 && jb >= 0 && ib < nx && jb < ny && mask[jb * nx + ib]) upB = Math.max(upB, sign * data[jb * nx + ib])
          }
          if (upA >= h0 + 0.5 * P && upB >= h0 + 0.5 * P) continue
          count++
          if (P >= minPromWidth && width < minW) {
            minW = width
            minAt = k
            minKind = `${sign > 0 ? 'raised' : 'groove'} P ${P.toFixed(2)} dir ${dx},${dy}`
          }
          const r = P / width
          if (r > worst) worst = r
        }
      }
    }
  }
  return { minFeatureMm: minW, worstRatio: worst, features: count, minAt, minKind }
}

/** Inward distance from the outline for every heightfield node. */
export function inwardDistance(hf: Pick<Heightfield, 'nx' | 'ny' | 'cellMm'>, size: SizeSpec): Float32Array {
  const sd = outlineSignedDistance(size)
  const { x0, y0 } = gridOrigin(hf)
  const out = new Float32Array(hf.nx * hf.ny)
  for (let j = 0; j < hf.ny; j++) for (let i = 0; i < hf.nx; i++) out[j * hf.nx + i] = -sd(x0 + i * hf.cellMm, y0 + j * hf.cellMm)
  return out
}

export type SurfaceStats = {
  maxDepthMm: number
  maxSlope: number
  minConvexRadiusMm: number
  minConcaveRadiusMm: number
  /** Concave radius along the inward normal where the relief rises from the border (Infinity if none). */
  minEdgeFilletMm: number
  borderDirty: number
}

/** Depth, slope, curvature and edge fillet of a heightfield. dIn = inward distance from the outline per node. */
export function surfaceStats(data: Float32Array, nx: number, ny: number, c: number, mask: Uint8Array, dIn: Float32Array, borderMm: number = MOULD.borderMm): SurfaceStats {
  let maxDepth = 0
  let maxSlope = 0
  let minConvex = Infinity
  let minConcave = Infinity
  let minEdge = Infinity
  let borderDirty = 0
  const kFlat = 1 / 400 // curvature below this (radius over 400 mm) counts as flat
  const c2 = c * c
  const bandLo = borderMm - c
  const bandHi = borderMm + MOULD.edgeRadiusMm + 2 * c
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (!mask[k] || (!borderMm && dIn[k] < -1e-6)) continue
      const h = data[k]
      if (h > maxDepth) maxDepth = h
      if (borderMm > 0 && dIn[k] < borderMm - 0.5 * c && Math.abs(h) > 0.02) borderDirty++
      if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) continue
      if (!mask[k - 1] || !mask[k + 1] || !mask[k - nx] || !mask[k + nx] || !mask[k - nx - 1] || !mask[k + nx + 1] || !mask[k - nx + 1] || !mask[k + nx - 1]) continue
      const hl = data[k - 1]
      const hr = data[k + 1]
      const hd = data[k - nx]
      const hu = data[k + nx]
      if (hl === h && hr === h && hd === h && hu === h && data[k + nx + 1] === h && data[k - nx - 1] === h) continue
      const hx = (hr - hl) / (2 * c)
      const hy = (hu - hd) / (2 * c)
      const s2 = hx * hx + hy * hy
      if (s2 > maxSlope) maxSlope = s2
      const hxx = (hr - 2 * h + hl) / c2
      const hyy = (hu - 2 * h + hd) / c2
      const hxy = (data[k + nx + 1] - data[k - nx + 1] - data[k + nx - 1] + data[k - nx - 1]) / (4 * c2)
      const w2 = 1 + s2
      const w = Math.sqrt(w2)
      const K = (hxx * hyy - hxy * hxy) / (w2 * w2)
      const Hm = ((1 + hy * hy) * hxx - 2 * hx * hy * hxy + (1 + hx * hx) * hyy) / (2 * w2 * w)
      const disc = Math.sqrt(Math.max(0, Hm * Hm - K))
      const k1 = Hm - disc // most convex (negative)
      const k2 = Hm + disc // most concave (positive)
      if (k1 < -kFlat && -1 / k1 < minConvex) minConvex = -1 / k1
      if (k2 > kFlat && 1 / k2 < minConcave) minConcave = 1 / k2
      // Edge transition: concave curvature along the inward normal where the surface rises from the border.
      const dk = dIn[k]
      if (borderMm > 0 && dk >= bandLo && dk <= bandHi && s2 > 1e-6) {
        let ux = dIn[k + 1] - dIn[k - 1]
        let uy = dIn[k + nx] - dIn[k - nx]
        const ul = Math.hypot(ux, uy) || 1
        ux /= ul
        uy /= ul
        const gu = hx * ux + hy * uy
        if (gu / Math.sqrt(s2) > 0.9) {
          const huu = ux * ux * hxx + 2 * ux * uy * hxy + uy * uy * hyy
          const kn = huu / ((1 + gu * gu) * w)
          if (kn > kFlat && 1 / kn < minEdge) minEdge = 1 / kn
        }
      }
    }
  }
  return {
    maxDepthMm: maxDepth,
    maxSlope: Math.sqrt(maxSlope),
    minConvexRadiusMm: minConvex,
    minConcaveRadiusMm: minConcave,
    minEdgeFilletMm: minEdge,
    borderDirty,
  }
}

const round2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 9999)

/** Build the report from the two measurement passes. */
export function reportFrom(surf: SurfaceStats, feat: FeatureStats, cellMm: number, label: string): MouldReport {
  const notes: string[] = []
  const minDraft = 90 - (Math.atan(surf.maxSlope) * 180) / Math.PI
  const edgeRadius = Math.min(MOULD.edgeRadiusMm, surf.minEdgeFilletMm)
  // Tolerance only absorbs rounding of the reported figures.
  const tol = 0.005
  if (surf.maxDepthMm > MOULD.maxDepthMm + tol) notes.push(`depth ${round2(surf.maxDepthMm)} mm over ${MOULD.maxDepthMm}`)
  if (minDraft < MOULD.minDraftDeg) notes.push(`draft ${round2(minDraft)} deg under ${MOULD.minDraftDeg}`)
  if (surf.minConvexRadiusMm < MOULD.minRadiusMm - tol) notes.push(`convex radius ${round2(surf.minConvexRadiusMm)} mm under ${MOULD.minRadiusMm}`)
  if (surf.minConcaveRadiusMm < MOULD.minRadiusMm - tol) notes.push(`concave radius ${round2(surf.minConcaveRadiusMm)} mm under ${MOULD.minRadiusMm}`)
  if (feat.minFeatureMm < MOULD.minFeatureMm - tol) notes.push(`feature ${round2(feat.minFeatureMm)} mm under ${MOULD.minFeatureMm}`)
  if (feat.worstRatio > MOULD.maxDepthToWidth + tol) notes.push(`relief to width ${round2(feat.worstRatio)} over ${MOULD.maxDepthToWidth}`)
  if (edgeRadius < MOULD.edgeRadiusMm - tol) notes.push(`edge radius ${round2(edgeRadius)} mm under ${MOULD.edgeRadiusMm}`)
  if (surf.borderDirty > 0) notes.push(`${surf.borderDirty} border points not flat`)
  const ok = notes.length === 0
  notes.unshift(`${label}, grid ${round2(cellMm)} mm, ${feat.features} sections, relief to width ${round2(feat.worstRatio)}`)
  return {
    ok,
    maxDepthMm: round2(surf.maxDepthMm),
    minConvexRadiusMm: round2(surf.minConvexRadiusMm),
    minConcaveRadiusMm: round2(surf.minConcaveRadiusMm),
    minFeatureMm: round2(feat.minFeatureMm),
    minDraftDeg: round2(minDraft),
    edgeRadiusMm: round2(edgeRadius),
    notes,
  }
}

export function checkMould(hf: Heightfield, shape: ShapeSpec, size: SizeSpec): MouldReport {
  const c = hf.cellMm
  let { nx, ny, data, mask } = hf
  let dIn = inwardDistance(hf, size)
  // Until the frame is fully formed, the relief still continues across the seam.
  const border = clampBorderMm(shape.borderMm)
  const flush = border === 0 || (shape.reliefVersion === 5 && border < FRAME_FADE_MM && hf.continuation?.partialBorderMm === border)
  if (hf.continuation && flush) {
    // Include both flanks of features straddling a seam. Always measure the
    // supplied face, using the continuation only outside its outline.
    const { pad } = hf.continuation
    nx += 2 * pad
    ny += 2 * pad
    data = hf.continuation.data.slice()
    mask = new Uint8Array(data.length).fill(1)
    dIn = inwardDistance({ nx, ny, cellMm: c }, size)
    for (let j = 0; j < hf.ny; j++) for (let i = 0; i < hf.nx; i++) {
      const k = j * hf.nx + i
      if (hf.mask[k]) data[(j + pad) * nx + i + pad] = hf.data[k]
    }
  }
  const surf = surfaceStats(data, nx, ny, c, mask, dIn, flush ? 0 : border)
  const feat = measureFeatures(data, nx, ny, c, mask, dIn, 1, 2, flush)
  const label = `${shape.primary}${shape.secondary ? ` + ${shape.secondary} (${shape.blendMode} ${round2(shape.blend)})` : ''}`
  return reportFrom(surf, feat, c, label)
}
