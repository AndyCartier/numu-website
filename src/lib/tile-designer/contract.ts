// The agreement between the two workstreams. Neither side changes this file alone.
// 23 Dec 2026: the public page (/design-your-tile) now uses the interview design model in ./types.ts
// (six families, sizes 200 to 600, Andy's mould limits, finishes ivory/rust/dark shown as White/Orange/Brown).
// Design, ShapeId and PatternId below stay only for relief.mjs. TileMaterial and Room still apply.
// Scene convention: metres, Y up. The feature wall is the plane z = 0, centred on x = 0, with the floor at y = 0
// and the room opening towards +z. The key light enters from the left, so rooms have no left wall and no shadow-casting ceiling.
import type { Group, Material } from 'three'

export type ShapeId = 'square' | 'hexagon' | 'plank'
export type PatternId = 'cells' | 'hyphae' | 'gills' | 'facets' | 'flutes' | 'star'
export type FinishId = 'ivory' | 'rust' | 'dark'
export type LayoutId = 'same' | 'turned' | 'scattered'

/** Everything that defines a tile and its wall layout. encode() and decode() in relief.mjs turn it into a design code. */
export type Design = {
  shape: ShapeId; pattern: PatternId
  density: number; depth: number      // depth in mm
  soft: number; vary: number          // 0 to 100
  seed: number                        // 0 to 999
  edge: 'run' | 'flat'; finish: FinishId
  gap: number; layout: LayoutId       // gap in mm
}

/** src/lib/tile-designer/look/material.ts exports createTileMaterial. */
export type TileMaterial = {
  material: Material                  // must work on InstancedMesh and vary the grain from one instance to the next
  setFinish(finish: FinishId): void
  setLayout(seed: number, columns: number): void   // instance order bottom-left, across each row
  dispose(): void
}
export type CreateTileMaterial = (textures: { colour: string; height: string }) => Promise<TileMaterial>

/** src/lib/tile-designer/look/rooms/index.ts exports ROOMS. */
export type Room = {
  id: string; name: string
  wall: { width: number; height: number; bottom: number }  // clear area for tiles, in metres
  start: { cols: number; rows: number }                    // opening layout for the square tile
  camera: { position: [number, number, number]; target: [number, number, number]; hfov: number }
  build(options: { wallColour: string }): { group: Group; dispose(): void }
}
