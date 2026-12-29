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
  if (finish > .5) {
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
const FAR = { rust: [0.267, 0.168, 0.118], dark: [0.35, 0.29, 0.232], softRust: 0.5, softDark: 0.5 }
const v3 = (c: number[]) => `vec3(${c.map(x => x.toFixed(4)).join(',')})`
export const pigment = `
  #define FAR_MEAN_RUST ${v3(FAR.rust)}
  #define FAR_MEAN_DARK ${v3(FAR.dark)}
  #define FAR_SOFT_RUST ${FAR.softRust.toFixed(3)}
  #define FAR_SOFT_DARK ${FAR.softDark.toFixed(3)}
  if (placement.w > .5) {
    bool mature = placement.w > 1.5;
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
      // Orange: nearly the whole face is stained. Deep rust brown on the flats, amber and honey in the
      // hollows, white growth breaking through in tufts and single flakes.
      float D = .76 + (large.r-centre.r*.95)*.7 + (mid.b-midC.b*.8)*.85 + small.g*.35 + (warp.z-centre.z*.8)*.45 + grit + mix(.06,.26,extent) + pool*.45 - crown*.08;
      // Keep the crowns warm even where the colour thins.
      D = max(D, .72 + (D-.72)*.35);
      float cover = mix(smoothstep(.15,.7,D)*.95, smoothstep(thr-soft,thr+soft,D), chipIn);
      float tone = clamp(.71 + (large.b-centre.b*.9)*1.2 + (mid.g-midC.g*.8)*1.1 + small.a*.6 + grit*.5 + (chipV-.5)*.7*chipVis + strength*.04 - .1,.2,1.1) - pool*.25;
      tone = clamp(tone,0.,1.);
      vec3 honey = vec3(.49,.27,.11), amber = vec3(.21,.086,.045), deep = vec3(.052,.019,.014);
      vec3 stain = tone < .5 ? mix(honey,amber,tone*2.) : mix(amber,deep,tone*2.-1.);
      stain *= .85 + .2*lum;
      // Mottling inside the stain, flake by flake, so no area reads as a flat wash.
      stain *= .6 + .75*clamp(.5 + grit*.9 + mid.a*1.1 + small.r*.8 + (chipV-.5)*.9*chipVis,0.,1.);
      float pepper = smoothstep(.86,.97,chipV)*smoothstep(.4,.8,D)*chipVis*chip.y;
      stain = mix(stain,vec3(.03,.016,.011),pepper);
      // The stain pools in the skin between flakes; the flakes themselves stand a little paler.
      float flake = chip.y*chipVis;
      cover *= 1.-.16*flake*smoothstep(.35,.9,chip.z);
      stain *= 1.+.35*flake*(chip.x-.35);
      // Pale flecks cluster on the lighter parts of the surface.
      float tuftN = fine.b*.55 + speck*.7 + small.a*.35 - (D-1.)*.08 + (skinT-.5)*.18;
      float tt = .33 + (chip.x-.5)*.25*chipVis;
      float tw = .11+.13*(1.-chipVis);
      float tuft = smoothstep(tt-tw,tt+tw,tuftN + crown*.1)*(1.-.8*pool)*mix(.55,1.,flake + 1.-chipVis);
      tuft = max(tuft, (1. - smoothstep(.0,.16,chip.z))*flake*.85);
      cover *= 1.-.7*tuft;
      g *= 1.+.1*tuft;
      heightM += tuft*.00021;
      diffuseColor.rgb = mix(g,stain,cover);
      flakeRelief = max(flakeRelief, cover);
    } else {
      // Brown: a dusty straw ground where the flakes show through a thin skin, with near-black gathered
      // in granular patches and scattered as single dark flakes.
      g = mix(g*vec3(.72,.68,.64), straw*vec3(.97,1.,1.16)*mix(.52,.94,chip.x), clamp(.22 + strawShow*1.2 + chip.y*chipVis*.45,0.,.85));
      g = mix(g, g*vec3(.78,.68,.56), smoothstep(.55,.85,thr)*chipIn*.8);
      // Patches run in broad soft streaks, as the dark growth does on the grown panels.
      vec4 streak = fieldAt(origin.yx + bent*vec2(1.1,2.6));
      float D = pool*.65 - crown*.3 + (large.g-centre.g*.7)*.8 + streak.r*1.3 + small.b*.45 + .27 + mix(-.08,.16,extent);
      // The black gathers grain by grain. The field gives a density; each grain (a flake when they can
      // be seen, fine noise when they cannot) turns black when the density passes its own threshold.
      // Low density reads as a dusty speckle, high density as a dense granular patch.
      float density = mix(.05 + .12*smoothstep(.25,.45,speck+.25*D), .93, smoothstep(.3,1.25,D));
      // A brown bleed around each patch, so the black has a soft edge rather than a hard outline.
      g = mix(g, g*vec3(.5,.4,.32), smoothstep(.05,.85,D)*.6);
      float gthr = clamp(mix(.5 + fine.r*.7 + speck*1.2, chip.z, chipVis), .03, .97);
      float gw = .09+.12*(1.-chipVis);
      // Feather the dark patches with fine surface detail at close range.
      float near = 1.-smoothstep(.0008,.0018,BAKE_FW(length(fwidth(tilePoint.xy))));
      float fray = fine.r*.5 + speck*.6 + (h-.5)*.8 + (skinT-.5)*.3;
      gthr = mix(gthr, clamp(.5 + (gthr-.5)*.7 + fray*.6, .03, .97), near);
      gw = mix(gw, .26, near);
      float cover = smoothstep(gthr-gw,gthr+gw,density);
      cover = max(cover, smoothstep(.88,.97,chipV)*chip.y*chipVis*(.55+.45*strength)*smoothstep(.2,.5,D)*(1.-.45*near));
      // Outside a patch the flakes stay straw or tan: black only where the patch is.
      cover *= smoothstep(.12,.4,D);
      vec3 black = mix(vec3(.012,.008,.009),vec3(.04,.023,.02),smoothstep(.3,.8,streak.a+.5));
      vec3 stain = black * (.8+.5*clamp(.5+grit+(chip.x-.5)*chipVis,0.,1.));
      // Thin growth is a mid brown and only dense growth reaches the dark, so straw never meets black directly.
      vec3 umber = vec3(.155,.106,.066) * (.8+.4*chip.x);
      vec3 grown = mix(mix(g,umber,smoothstep(0.,.6,cover)), stain, smoothstep(.35,1.,cover));
      diffuseColor.rgb = mix(mix(g,stain,cover), grown, near);
      flakeRelief = max(flakeRelief, .8);
    }
    // Keep the finish legible when several millimetres of material share a pixel.
    float far = smoothstep(.0012,.004,BAKE_FW(length(fwidth(tilePoint.xy))));
    diffuseColor.rgb = mix(diffuseColor.rgb, mature ? FAR_MEAN_DARK : FAR_MEAN_RUST, far*(mature ? FAR_SOFT_DARK : FAR_SOFT_RUST));
  }
`
