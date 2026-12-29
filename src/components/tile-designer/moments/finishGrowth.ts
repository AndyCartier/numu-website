/**
 * The new finish spreading over the close-up's relief when a visitor picks one.
 *
 * Each frame draws the finish that was there, then the new one over it as far as it has come (look/growth.ts). The
 * table's light, which differs a little per finish, crosses over with it. The last frame is an ordinary one, so the
 * tile at rest is drawn exactly as without this file.
 *
 * A pick while another is still spreading follows behind it over the same course, so the last pick always covers
 * the rest. Nothing runs between picks. A pick is a plain change when the spreading material is not ready yet,
 * under reduced motion, while the close-up is hidden by another view, and when frames turn out slow.
 */
import * as T from 'three'
import type { FinishId } from '@/lib/tile-designer/types'
import { growthField, type GrowthField } from '@/lib/tile-designer/look/growth'
import type { SeededTile } from '@/lib/tile-designer/look/material'

const DURATION_MS = 1250
/** Picks spreading at once. A further one takes over the latest. */
const MAX_LAYERS = 3
/** A long frame moves the front no further than this, so it never jumps. */
const MAX_STEP_MS = 34
const SLOW_FRAME_MS = 34

type Wear = { hemi: number; env: number; exposure: number; roughness: number }
type Subject = { renderer: T.WebGLRenderer; scene: T.Scene; camera: T.Camera; tile: SeededTile; field: T.InstancedMesh; ground: T.Object3D; hemi: T.HemisphereLight | null }

const ease = (t: number) => 1 - (1 - t) ** 1.25
const smooth = (t: number) => t * t * (3 - 2 * t)

export function createFinishGrowth(wear: (finish: FinishId) => Wear) {
  let base: FinishId = 'ivory'
  let layers: { finish: FinishId; ms: number }[] = []
  let last = 0, gaps: number[] = []
  let field: GrowthField | null = null, fieldOf: T.BufferGeometry | null = null
  let warmed: 'no' | 'busy' | 'yes' = 'no'
  let alive = true

  const cut = () => { layers = []; gaps = []; last = 0 }
  return {
    active: () => layers.length > 0,
    cut,
    /** Starts `to` spreading over `from`. False: draw the change plainly. */
    pick(from: FinishId, to: FinishId) {
      if (warmed !== 'yes' || matchMedia('(prefers-reduced-motion: reduce)').matches) { cut(); return false }
      if (!layers.length) { base = from; last = 0; gaps = [] }
      if (layers.length === MAX_LAYERS) layers[MAX_LAYERS - 1].finish = to
      else layers.push({ finish: to, ms: 0 })
      return true
    },
    /** Compiles the spreading material without blocking, once the close-up has drawn. */
    warm({ renderer, scene, camera, tile, field: mesh }: Subject) {
      if (warmed !== 'no') return
      warmed = 'busy'
      const material = mesh.material
      mesh.material = tile.growMaterial
      const ready = renderer.compileAsync(scene, camera)
      mesh.material = material
      ready.then(() => { if (alive) warmed = 'yes' }, () => { /* picks stay plain */ })
    },
    /** Draws one frame of the spread; false when there is none (any more) and the frame is an ordinary one. */
    draw({ renderer, scene, camera, tile, field: mesh, ground, hemi }: Subject, seed: number) {
      if (!layers.length) return false
      const now = performance.now()
      const step = last ? now - last : 0
      last = now
      if (step && gaps.length < 6) {
        gaps.push(step)
        if (gaps.length === 6 && [...gaps].sort((a, b) => a - b)[3] > SLOW_FRAME_MS) { cut(); return false }
      }
      for (const l of layers) l.ms += Math.min(step, MAX_STEP_MS)
      while (layers.length && layers[0].ms >= DURATION_MS) base = layers.shift()!.finish
      if (!layers.length) { cut(); return false }
      if (!field || fieldOf !== mesh.geometry) {
        field?.map.dispose()
        field = growthField(mesh.geometry, seed)
        fieldOf = mesh.geometry
      }

      const light = (w: Wear) => {
        if (hemi) hemi.intensity = w.hemi
        scene.environmentIntensity = w.env
        renderer.toneMappingExposure = w.exposure
      }
      const material = mesh.material as T.MeshStandardMaterial, grow = tile.growMaterial
      const background = scene.background, { autoClear } = renderer
      const code = mesh.userData.finishAttr as T.InstancedBufferAttribute
      const own = code.getX(0)
      try {
        // The finish that was there, with the shadows both share.
        const under = wear(base)
        light(under)
        material.roughness = under.roughness
        code.setX(0, FINISH_CODE[base]); code.needsUpdate = true
        ground.visible = false
        renderer.render(scene, camera)
        // The table around it, its light on the way from one finish's to the other's.
        renderer.autoClear = false
        renderer.shadowMap.autoUpdate = false
        scene.background = null
        const table = { ...under }
        for (const l of layers) {
          const to = wear(l.finish), k = smooth(l.ms / DURATION_MS)
          for (const key of ['hemi', 'env', 'exposure'] as const) table[key] += (to[key] - table[key]) * k
        }
        light(table)
        ground.visible = true
        mesh.visible = false
        renderer.render(scene, camera)
        // The new finish, as far as it has come.
        ground.visible = false
        mesh.visible = true
        mesh.material = grow
        for (const l of layers) {
          const over = wear(l.finish)
          light(over)
          grow.roughness = over.roughness
          tile.setFinish(l.finish)
          tile.setGrowth(field, ease(l.ms / DURATION_MS))
          renderer.render(scene, camera)
        }
      } finally {
        mesh.material = material
        mesh.visible = ground.visible = true
        scene.background = background
        renderer.autoClear = autoClear
        renderer.shadowMap.autoUpdate = true
        code.setX(0, own); code.needsUpdate = true
      }
      return true
    },
    dispose() { alive = false; cut(); field?.map.dispose(); field = null; fieldOf = null },
  }
}

const FINISH_CODE: Record<FinishId, number> = { ivory: 0, rust: 1, dark: 2 }
