import { ORANGE_FAR, orange } from './orange'
import { BROWN_FAR, brown } from './brown'
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'

// Independent random samples. No tile masks are stored in this texture.
export function noiseSource() {
  const values = new Uint8Array(256 * 256 * 4)
  let state = 318759
  for (let i = 0; i < values.length; i++) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    values[i] = state >>> 24
  }
  const noise = new DataTexture(values, 256, 256)
  noise.wrapS = noise.wrapT = RepeatWrapping
  noise.magFilter = LinearFilter
  noise.minFilter = LinearMipmapLinearFilter
  noise.generateMipmaps = true
  noise.needsUpdate = true
  return noise
}

export const shared = `
  flat varying vec4 pigmentParams;
  flat varying vec4 placement;
`

export const parameters = `
  uniform float designSeed;
  uniform float columns;
  uniform float finishId;
  #ifdef TILE_FINISH_ATTRIBUTE
    attribute float tileFinish;
  #endif
  uint scramble(uint x) {
    x ^= x >> 16u;
    x *= 0x7feb352du;
    x ^= x >> 15u;
    x *= 0x846ca68bu;
    return x ^ (x >> 16u);
  }
  float sample01(uint value) {
    return float(scramble(value) >> 8u) / 16777216.;
  }
`

export const locate = `
  float finish = finishId;
  #ifdef TILE_FINISH_ATTRIBUTE
    finish = tileFinish;
  #endif
  pigmentParams = vec4(0.);
  placement = vec4(0.);
  if (finish > .02) {
    uint col = uint(tileId) % uint(columns);
    uint row = uint(tileId) / uint(columns);
    uint key = scramble(uint(designSeed) * 65536u + row * 256u + col);
    float angle = 6.2831853 * sample01(key+1u);
    pigmentParams = vec4(cos(angle), sin(angle), sample01(key+2u), sample01(key+3u));
    placement = vec4(sample01(key+4u), sample01(key+5u), sample01(key+6u), finish);
  }
`

export const noiseFunctions = `
  uniform sampler2D randomField;
  uniform vec3 reliefRange;
  // Patch scale for the tile's size: 1 up to a 300 mm tile, so larger tiles carry larger patches.
  uniform float patchScale;
  vec4 fieldAt(vec2 coord) {
    vec2 cell = floor(coord);
    vec2 t = fract(coord);
    t = t*t*(3.-2.*t);
    return texture2D(randomField,(cell+t+.5)/256.)-.5;
  }
`

/** Linear room colours relative to ivory. Keep some local variation as individual flecks recede. */
const FAR = { rust: ORANGE_FAR.mean, dark: BROWN_FAR.mean, softRust: ORANGE_FAR.soft, softDark: BROWN_FAR.soft }
const v3 = (c: number[]) => `vec3(${c.map(x => x.toFixed(4)).join(',')})`
export const pigment = `
  #define FAR_MEAN_RUST ${v3(FAR.rust)}
  #define FAR_MEAN_DARK ${v3(FAR.dark)}
  #define FAR_SOFT_RUST ${FAR.softRust.toFixed(3)}
  #define FAR_SOFT_DARK ${FAR.softDark.toFixed(3)}
  // Shine of the skin, 0 felt to 1 lacquer. Read again where the roughness is set (material.ts).
  float gloss = 0.;
  if (placement.w > .02) {
    bool mature = placement.w > 1.5;
    // How far this tile has grown within its finish, 0 young to 1 old; a plain finish sits at .5.
    // Drift moves it from tile to tile. White tiles near Orange carry a trace: ripe is then below 0.
    float ripe = placement.w < .5 ? placement.w - .5 : clamp(placement.w - (mature ? 1.5 : .5), 0., 1.);
    vec2 dir = pigmentParams.xy;
    // On the sides the pattern also runs with depth, so it does not streak straight down the edge.
    vec2 uv = mat2(dir.x,dir.y,-dir.y,dir.x)*(tilePoint.xy + tilePoint.z*(1.-abs(tileAxis.z))*vec2(.83,-.56));
    vec2 origin = placement.xy*236.;
    vec2 q = uv * vec2(6.6,4.8) * mix(.85,1.4,pigmentParams.z) * patchScale;
    vec4 warp = fieldAt(origin + q*1.37);
    vec2 bent = q + warp.xy*.63 + fieldAt(origin.yx+q*4.2).zw*.21;
    vec4 large = fieldAt(origin + bent);
    // The large field's value near the tile centre. Taking most of it away keeps every tile within the
    // range seen on the grown panels: no tile comes out almost clean or almost solid.
    vec4 centre = fieldAt(origin);
    vec4 mid = fieldAt(origin.yx + bent*2.85);
    // The same for the mid field, so the first tile a visitor sees is as stained as any other.
    vec4 midC = fieldAt(origin.yx + (centre.xy*.63 + fieldAt(origin.yx).zw*.21)*2.85);
    vec4 small = fieldAt(origin + q*10.4);
    // Fine detail stays the same physical size on every tile.
    vec4 fine = fieldAt(origin.yx + uv*205.);
    float extent = pigmentParams.w;
    float strength = placement.z;
    // Stain follows the relief by local concavity, not height: grooves and hollows collect it, crowns and
    // ridges stay paler, and a flat border at any height is left alone. Wobbled by noise so the edge of
    // a pool is never a contour line.
    float cav = clamp(shadeCav + mid.a*.25, -1., 1.);
    float pool = smoothstep(.05,.6,cav);
    float crown = smoothstep(.05,.6,-cav);
    float thr = mix(.5,chip.z,chipVis);
    float soft = .13+.25*(1.-chipVis);
    // Fine grit keeps stain edges ragged when the flakes are too small to draw.
    float speck = fieldAt(origin + uv*610.).g;
    float grit = (fine.r*1.1 + speck*.9)*(1.-chipVis*.7);
    vec3 g = diffuseColor.rgb;
    float lum = dot(g,vec3(.3,.59,.11))/.69;
    if (!mature) {
${orange}
    } else {
${brown}
    }
    // Keep the finish legible when several millimetres of material share a pixel.
    float far = smoothstep(.0012,.004,BAKE_FW(length(fwidth(tilePoint.xy))));
    diffuseColor.rgb = mix(diffuseColor.rgb, mature ? FAR_MEAN_DARK : FAR_MEAN_RUST, (ripe < 0. ? 0. : 1.)*far*(mature ? FAR_SOFT_DARK : FAR_SOFT_RUST));
  }
`
