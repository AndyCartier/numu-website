/**
 * Who gets the path-traced still, decided before anything heavy loads. This file imports no renderer code, so the
 * close-up can ask it on every idle moment and only fetch pathtrace/refine (and its renderer chunk) when the answer
 * is yes. refine.ts asks it again before it starts.
 */
import type * as T from 'three'

type Dev = { __tdRefineForce?: boolean }
const dev = () => (process.env.NODE_ENV === 'development' && typeof window !== 'undefined' ? (window as unknown as Dev) : ({} as Dev))

/** The little of WebGPU's adapter that the gate reads (the project carries no WebGPU type package). */
type Adapter = { info?: { isFallbackAdapter?: boolean }; limits: { maxStorageBufferBindingSize: number; maxTextureDimension2D: number } }
type Gpu = { requestAdapter(o?: { powerPreference?: string }): Promise<Adapter | null> }
let adapterPromise: Promise<Adapter | null> | null = null
let verdict: boolean | null = null
const SLOW_KEY = 'td-refine-slow'

/** Cheap checks, synchronous: WebGPU present, a fine pointer, a window big enough for the desktop layout (asked again on
 *  every idle moment, so widening the window later lets it in), not judged too slow this session. */
export function refineCandidate() {
  if (typeof window === 'undefined' || !('gpu' in navigator)) return false
  if (dev().__tdRefineForce) return true
  if (window.matchMedia('(pointer: coarse), (hover: none)').matches) return false
  // Window, not screen (Andy, 28 Dec 2026): a small browser window on a big desktop screen gets the live view only.
  if (window.innerWidth < 1024 || window.innerHeight < 600) return false
  try { if (sessionStorage.getItem(SLOW_KEY)) return false } catch { /* storage blocked: probe again */ }
  return true
}

/** The timing probe failed: no more refinement on this device this session. */
export function markSlow() {
  verdict = false
  try { sessionStorage.setItem(SLOW_KEY, '1') } catch { /* nothing to remember with */ }
}

/**
 * Full gate: a hardware WebGPU adapter with room for the kernels, and a WebGL2 renderer able to bake (float colour
 * buffers, large textures) that does not report a software or low-end mobile GPU. Reads the live renderer only, so
 * it runs before the renderer chunk is fetched. The answer is kept for the page's life.
 */
export async function refineSupported(gl: T.WebGLRenderer) {
  if (!refineCandidate()) return false
  if (dev().__tdRefineForce) return !!(await adapter())
  if (verdict !== null) return verdict
  const a = await adapter()
  verdict = !!a && check(a, gl)
  return verdict
}

function adapter() {
  adapterPromise ??= (navigator as Navigator & { gpu: Gpu }).gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
  return adapterPromise
}

function check(adapter: Adapter, gl: T.WebGLRenderer) {
  if (adapter.info?.isFallbackAdapter) return false
  if (adapter.limits.maxStorageBufferBindingSize < 128 * 2 ** 20 || adapter.limits.maxTextureDimension2D < 8192) return false
  const caps = gl.capabilities
  if (!caps.isWebGL2 || caps.maxTextureSize < 8192 || !gl.extensions.has('EXT_color_buffer_float')) return false
  const ctx = gl.getContext()
  const info = ctx.getExtension('WEBGL_debug_renderer_info')
  const name = String(info ? ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER))
  return !/swiftshader|llvmpipe|softpipe|software|basic render|mali|adreno|powervr|apple gpu\)?$/i.test(name)
}
