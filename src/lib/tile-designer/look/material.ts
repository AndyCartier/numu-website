import { type BufferGeometry, Vector3, Vector4, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, RepeatWrapping, TextureLoader } from 'three'
import { locate, noiseFunctions, noiseSource, parameters, pigment, shared } from './pigment'
import { growthDeclare, growthEarly, growthFront, growthMask, type GrowthField } from './growth'
import type { CreateTileMaterial, TileMaterial } from '../contract'

const varyings = `
varying vec3 tilePoint;
varying vec3 tileAxis;
varying vec3 grainSeed;
varying vec3 rimView;
varying vec3 upView;
varying float shadeAO;
varying float shadeCav;
varying float shadeRim;
`
// tileShade comes from tileField: xy bends the normal at the top edge, z is local concavity, w is ambient occlusion.
// Geometry without it reads the default (0,0,0,1): no bend, no occlusion.
const attributes = `
attribute vec4 tileShade;
`
// Relief rise for the close-up's opening: 1 is the full relief, 0 lays it flat on the face of the slab. The slab
// and its sides keep their shape; only the relief above the face (reliefRange.x) is scaled, normals with it.
const riseUniforms = `
uniform float rise;
uniform vec3 reliefRange;
`
// UV-space bake for the path-traced still (TILE_BAKE only): the top face is drawn flat into a texture, x and y
// mapped by bakeRect, so the procedural surface can be handed to a renderer that cannot run this shader.
// bakeScale widens the screen footprint to the live view's, so chips and grain fade exactly as they do there.
const bakeVertex = `
#ifdef TILE_BAKE
  uniform vec4 bakeRect;
#endif
`
const bakeProject = `
#ifdef TILE_BAKE
  gl_Position = vec4(position.xy*bakeRect.zw + bakeRect.xy, -.9*normal.z, 1.);
#endif
`
const bakeFragment = `
#ifdef TILE_BAKE
  uniform float bakeMode;
  uniform float bakeScale;
  #define BAKE_FW(x) ((x)*bakeScale)
#else
  #define BAKE_FW(x) (x)
#endif
`
// Albedo (sRGB, with the chip crevices folded in) or the tangent-space normal, tangent along +x of the face.
const bakeOutput = `
#ifdef TILE_BAKE
  if (bakeMode < .5) gl_FragColor = sRGBTransferOETF(vec4(diffuseColor.rgb*mix(1.,crevice,.5), 1.));
  else {
    vec3 bn = normalize(bakeGeoN), bt = normalize(vec3(1.,0.,0.) - bn*bn.x), bb = cross(bn, bt);
    vec3 n = normalize(normal);
    gl_FragColor = vec4(vec3(dot(n,bt), dot(n,bb), dot(n,bn))*.5+.5, 1.);
  }
#endif
`
const riseNormal = `
  if (rise < .999 && position.z > reliefRange.x - 1.e-5 && objectNormal.z > .05) objectNormal = normalize(vec3(objectNormal.xy*rise, objectNormal.z));
`
const risePosition = `
  if (rise < .999 && position.z > reliefRange.x) transformed.z = reliefRange.x + (position.z - reliefRange.x)*rise;
`
const vertex = `
  mat3 basis = mat3(modelMatrix);
  float tileId = 0.;
  #ifdef USE_INSTANCING
    basis *= mat3(instanceMatrix);
    tileId = float(gl_InstanceID);
  #endif
  // Preserve physical scale whether the caller scales the mesh or its geometry.
  tilePoint = position * vec3(length(basis[0]),length(basis[1]),length(basis[2]));
  tileAxis = normal;
  grainSeed = fract((tileId+1.) * vec3(.75487767,.56984029,.438579));
  vec3 rimO = vec3(tileShade.xy,0.), upO = vec3(0.,0.,1.);
  #ifdef USE_INSTANCING
    rimO = mat3(instanceMatrix)*rimO;
    upO = mat3(instanceMatrix)*upO;
  #endif
  rimView = normalMatrix*rimO;
  upView = normalize(normalMatrix*upO);
  shadeAO = tileShade.w;
  shadeCav = tileShade.z;
  shadeRim = length(tileShade.xy);
`
const surface = `
  // 1 in the studio close-up, 0 on walls. Room and photo walls keep the shading their lightness was matched with.
  uniform float studio;
  uniform float rise;
  // Studio key falloff across the tile: xy the key's direction along the face, z the change per metre.
  uniform vec3 keyFall;
  uniform sampler2D skin;
  uniform sampler2D grain;
  uniform sampler2D fibre;
  vec3 projectSkin(sampler2D tex, vec3 p, vec3 weights) {
    return texture2D(tex,p.yz).rgb*weights.x
         + texture2D(tex,p.zx).rgb*weights.y
         + texture2D(tex,p.xy).rgb*weights.z;
  }
  // The photographed skin and grain run on a diagonal. In the studio a second sample, turned a quarter and
  // offset, is averaged in and the contrast restored (two independent samples: times sqrt 2 about the mean),
  // so close up the detail has no direction and does not read as hatching.
  vec3 projectSkinIso(sampler2D tex, vec3 p, vec3 weights, vec3 mean) {
    vec3 a = projectSkin(tex, p, weights);
    if (studio < .5) return a;
    vec3 q = vec3(p.y*1.07+.37, -p.x*1.07+.61, p.z*1.07+.23);
    vec3 r = texture2D(tex,vec2(q.z,-p.y*1.07+.53)).rgb*weights.x
           + texture2D(tex,vec2(-p.x*1.07+.29,q.z)).rgb*weights.y
           + texture2D(tex,q.xy).rgb*weights.z;
    return mean + (a + r - 2.*mean)*.7071;
  }
  uint chipHash(uint x) {
    x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu;
    return x ^ (x >> 16u);
  }
  // Palm fibre chips, as in the grown panels: short flakes of random direction pressed into the
  // mycelium skin, overlapping like a loose pile. p is in millimetres. Where flakes overlap, the one
  // higher in the pile shows. x and z: two independent values for the flake, y: 1 inside a flake and 0
  // in the skin between, w: distance in flake units. facet: the flake's slope (xy, along p) and height
  // in mm (z). Each flake lies at its own small tilt and rolls off at its rim, so under a low light the
  // surface breaks into small lit and shaded facets. The slope is exact, so edges do not alias.
  vec4 chipField(vec2 p, out vec3 facet) {
    const float cell = 1.65;
    vec2 home = floor(p/cell);
    float best = 9., v1 = 0., v2 = 0., dist0 = 9.;
    facet = vec3(0.);
    for (int j=-1; j<=1; j++) for (int i=-1; i<=1; i++) {
      vec2 c = home + vec2(i,j);
      uint k = chipHash(uint(int(c.x)+8192)*2654435761u ^ uint(int(c.y)+8192)*2246822519u);
      uint k2 = chipHash(k ^ 0x9e3779b9u);
      vec2 centre = (c + vec2(float(k & 1023u), float((k>>10u) & 1023u))/1023.)*cell;
      float a = float((k>>20u) & 1023u)/1023.*3.14159265;
      vec2 cs = vec2(cos(a),sin(a));
      vec2 d = p-centre;
      vec2 local = vec2(dot(d,cs), dot(d,vec2(-cs.y,cs.x)));
      // Chopped fibre: shards from short specks to long slivers, some tapered, some angular.
      uint ks = k*0x9e3779b1u;
      float len = float(k2 & 255u)/255.;
      vec2 size = vec2(mix(.7,2.7,len*len), mix(.35,.72,float((k2>>8u) & 255u)/255.));
      float taper = (float((ks>>16u) & 255u)/255.-.5)*1.2;
      float ang = float(ks>>24u)/255.*.75;
      vec2 l = local/size;
      l.y /= max(.25, 1.+taper*l.x);
      float round_ = length(l);
      float dist = mix(round_, abs(l.x)+abs(l.y), ang);
      float layer = float((k2>>16u) & 255u)/255.;
      // Inside a flake the highest one wins; in the gaps, the nearest edge.
      float score = dist < 1. ? 1.-layer : 1.+dist;
      if (score < best) {
        best = score;
        dist0 = dist;
        uint k3 = chipHash(k2 + 0x632be5abu);
        v1 = float((k3>>16u) & 255u)/255.;
        v2 = float((k2>>24u) & 255u)/255.;
        vec2 tilt = (vec2(float(k3 & 255u), float((k3>>8u) & 255u))/255.-.5)*.27;
        float A = .07 + .19*layer + dot(local, tilt);
        float t = clamp((dist-.5)/.5,0.,1.);
        float e = 1.-t*t*(3.-2.*t);
        float de = -12.*t*(1.-t);
        // Back from flake axes to p: local = R d, so d/dd = transpose(R) d/dlocal. The taper is left out.
        vec2 dl = mix(l/max(round_,.05), sign(l), ang)/size;
        vec2 gLocal = tilt*e + A*de*dl;
        facet = vec3(cs*gLocal.x + vec2(-cs.y,cs.x)*gLocal.y, A*e);
      }
    }
    return vec4(v1, 1.-smoothstep(.68,1.,dist0), v2, dist0);
  }
`
const colour = `
  vec3 w = tileAxis*tileAxis;
  w *= w;
  w /= dot(w,vec3(1.));
  vec3 p = tilePoint + grainSeed*.39;
  vec3 base = projectSkinIso(skin,p*4.8,w,vec3(.802));
  float h = projectSkinIso(grain,p*6.1,w,vec3(.674)).r;
  float cloud = projectSkinIso(skin,p*1.72,w,vec3(.802)).r-.85;
  vec3 flow = p*5.2 + .023*sin(p.yzx*69.+p.zxy*19.);
  flow.xy += tilePoint.z*vec2(1.6,-1.2);
  float frontFibre = texture2D(fibre,flow.xy).r;
  float f = max(0.,.96-(frontFibre*w.z+texture2D(fibre,p.yz*5.2).r*w.x+texture2D(fibre,p.zx*5.2).r*w.y)) * clamp(1. + 4.*(h-.5),.18,1.22);
  // Chips are drawn on the face that looks most toward the normal. When a chip is smaller than
  // about a pixel they fade to their average, so far walls do not shimmer.
  vec2 cp = (w.z > max(w.x,w.y) ? p.xy : (w.x > w.y ? p.yz : p.zx)) * 1000.;
  vec3 facet;
  vec4 chip = chipField(cp, facet);
  float chipVis = 1.-smoothstep(.25,.9,BAKE_FW(length(fwidth(cp))));
  // Fine pores of the skin, about a millimetre across.
  float pores = fieldAt(cp*.9).b*.9;
  float chipIn = mix(.4,chip.y,chipVis);
  float chipV = mix(.5,chip.x,chipVis);
  // Cream skin. Fibres show as faint, slightly varied flakes, never as dark hairs.
  vec3 ground = (vec3(.742,.732,.696) + (base-.85)*.68 + cloud*.48)
    * (1.+(grainSeed.z-.5)*.08) * (1.-f*vec3(.10,.12,.15));
  ground *= mix(vec3(1.015), mix(vec3(.935,.915,.875),vec3(1.03,1.012,.975),chipV), chipIn);
  // The mycelium skin is thicker in some places than others. Where it thins, the palm flakes show
  // their own straw colour: barely on White, plainly on Brown.
  float skinT = clamp(.55 + cloud*2.4 + (h-.5)*1.6 + pores*.6, 0., 1.);
  vec3 straw = mix(vec3(.56,.47,.33), vec3(.76,.69,.53), chipV);
  float strawShow = chipIn*(1.-skinT);
  ground = mix(ground, straw, strawShow*.32);
  // A thick skin softens the flakes' relief.
  float flakeRelief = mix(.45,1.,1.-skinT);
  diffuseColor.rgb *= ground;
  // Fine, irregular grain over softer changes in relief at about 3 and 9 mm.
  float lumps = fieldAt(cp*.33).r + fieldAt(cp*.11 + 31.).g*1.35;
  // Under the studio's raking key, the smooth value noise of the lumps reads as hatching across the light, so
  // the studio leans on the photographed grain instead and keeps a little of the noise.
  float heightM = .00046*h-.00004*f+.00008*pores + .001*cloud + .00036*lumps;
  if (studio > .5) heightM = .00056*h-.00004*f+.00005*pores + .001*cloud + .00018*lumps;
`
// Studio only: grown arrises are softened and slightly worn, so they catch the light a little paler than the face.
const arris = `
  float sideBand = (1.-smoothstep(.05,.3,abs(tileAxis.z))) * smoothstep(reliefRange.x-.004, reliefRange.x, tilePoint.z);
  float arrisAmt = max(sideBand, clamp(shadeRim*1.3,0.,1.)) * studio;
  if (arrisAmt > 0.) {
    float wear = clamp(.55 + fieldAt(cp*.35).r*1.8 + fieldAt(cp*1.3).g*.8, 0., 1.);
    vec3 paleArris = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3,.59,.11))), .3)*1.1 + vec3(.03,.027,.022);
    diffuseColor.rgb = mix(diffuseColor.rgb, paleArris, arrisAmt*wear*.6);
  }
`
// Surface gradient from screen derivatives in view space, in metres.
const bump = `
  #ifdef TILE_BAKE
    vec3 bakeGeoN = normal;
  #endif
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 u = cross(dy,normal), v = cross(normal,dx);
  float det = dot(dx,u);
  vec3 slope = (u*dFdx(heightM)+v*dFdy(heightM))*sign(det)/max(abs(det),1.e-12);
  float footprint = BAKE_FW(max(length(dx),length(dy)));
  // Walls lift the fine relief with distance so it still reads; the studio eases it instead, so a small
  // close-up does not turn the grain into noise.
  // The fine grain and the flakes rise with the relief, so the opening's flat slab under a grazing key is not stone.
  float riseDetail = mix(.12, 1., rise);
  normal = normalize(normal - slope * riseDetail * mix(1.,mix(2.2,1.3,studio),smoothstep(.00017,.0009,footprint)));
  // Flake facets: carry the exact slope from the chip plane into view space through the screen derivatives of cp.
  vec2 cx = dFdx(cp), cy = dFdy(cp);
  float cdet = cx.x*cy.y - cx.y*cy.x;
  if (abs(cdet) > 1.e-8 && chipVis > .01) {
    vec3 tu = normalize(dx*cy.y - dy*cx.y), tv = normalize(dy*cx.x - dx*cy.x);
    normal = normalize(normal - (facet.x*tu + facet.y*tv)*sign(cdet)*chipVis*chipVis*.65*flakeRelief*riseDetail);
  }
  // Grown edges are soft: the top face rolls over the last few millimetres, and the side rolls up to meet it.
  float sideRoll = (1.-smoothstep(.05,.2,abs(tileAxis.z))) * smoothstep(reliefRange.x-.003,reliefRange.x,tilePoint.z);
  normal = normalize(normal + rimView*.9 + upView*sideRoll*.9);
`
// Occlusion from the relief and the chips, and the soft brightening of a felted surface at grazing view.
const occlusion = `
  float aoRaw = clamp(shadeAO,0.,1.);
  aoRaw = mix(1., aoRaw, rise);
  // In the studio the key light and its shadow model the relief. Occlusion is kept for the deep part of a
  // groove only, so an open hollow is not a grey band, and it warms as it deepens: light that reaches the
  // bottom of a groove has bounced off the cream walls on the way.
  float aoDeep = 1.-.42*smoothstep(.12,.34,1.-aoRaw);
  float ao = mix(mix(1.,aoRaw,.75), aoDeep, studio);
  float warmth = placement.w < .5 ? 1. : studio;
  vec3 aoFill = mix(vec3(ao), pow(vec3(ao), vec3(.8,1.,1.3)), warmth);
  float crevice = 1.-.09*chipVis*smoothstep(.7,1.,chip.w)*(1.-smoothstep(1.,1.5,chip.w));
  // Fill that has bounced around a warm studio before it reaches the shaded flanks.
  reflectedLight.indirectDiffuse *= aoFill*crevice*mix(vec3(1.), vec3(1.03,1.,.95), studio);
  reflectedLight.indirectSpecular *= ao;
  reflectedLight.directDiffuse *= mix(mix(1.,ao,.2), 1., studio)*mix(1.,crevice,.5);
  // The softbox's falloff: a little brighter on the side of the tile nearest the light.
  reflectedLight.directDiffuse *= 1. + studio*clamp(dot(tilePoint.xy, keyFall.xy)*keyFall.z, -.3, .3);
  float graze = pow(1.-saturate(dot(normal,geometryViewDir)),3.);
  reflectedLight.indirectDiffuse *= 1.+.45*graze;
`

export type SeededTile = TileMaterial & {
  setLayout(seed: number, columns: number): void
  /** Relief height, 0 flat to 1 full (the close-up's opening). Set it back to 1 after drawing. */
  setRise(rise: number): void
  /** Shadow depth material that follows setRise; put it on the mesh as customDepthMaterial. */
  depthMaterial: MeshDepthMaterial
  /** Measures the geometry's relief range now (otherwise done on the first colour pass, after the shadow pass). */
  measure(geometry: BufferGeometry): void
  /** Studio shading for the close-up (deep-only, warm occlusion, worn arrises, key falloff). Walls render with it off. */
  setStudio(on: boolean): void
  /** Studio key falloff: the key's direction along the tile face (x, y) and the change in brightness per metre. */
  setKeyFalloff(x: number, y: number, perMetre: number): void
  /**
   * UV-space bake of the studio surface, for the path-traced still. Draw the tile's geometry with this material,
   * untransformed, to a render target: the top face lands flat in it, x and y mapped by setBake's rect.
   */
  bakeMaterial: MeshStandardMaterial
  /** rect: clip = xy * (z, w) + (x, y). mode 0: sRGB albedo, 1: tangent-space normal. scale: live footprint / texel. */
  setBake(rect: Vector4, mode: 0 | 1, scale: number): void
  /** The finish set by setFinish, blended over what is drawn already as far as setGrowth says (look/growth.ts). */
  growMaterial: MeshStandardMaterial
  setGrowth(field: GrowthField, progress: number): void
}

export async function createTileMaterial(textures: Parameters<CreateTileMaterial>[0]): Promise<SeededTile> {
  const loader = new TextureLoader()
  const results = await Promise.allSettled(
    [textures.colour, textures.height, '/tile-designer/look/fleck.jpg'].map(url => loader.loadAsync(url))
  )
  const maps = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
  const release = () => maps.forEach(t => t.dispose())
  const failure = results.find(r => r.status === 'rejected')
  if (failure) {
    release()
    throw failure.reason
  }
  // Sample the photo as encoded tonal variation around the reference ivory.
  for (const map of maps) map.wrapS = map.wrapT = RepeatWrapping
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 })
  const source = noiseSource()
  const finishId = { value: 0 }
  const designSeed = { value: 0 }
  const columns = { value: 1 }
  const studio = { value: 0 }
  // Closed page meshes include a back at zero. Measure the front only so
  // changing the slab thickness never moves the colour into the crests.
  const ranges = new WeakMap<BufferGeometry, Vector3>()
  const range = { value: new Vector3(.02,.052,1) }
  const spans = new WeakMap<BufferGeometry, number>()
  const patchScale = { value: 1 }
  const rise = { value: 1 }
  const keyFall = { value: new Vector3(-.9,.4,0) }
  const bakeRect = { value: new Vector4(-1,-1,1,1) }, bakeMode = { value: 0 }, bakeScale = { value: 1 }
  const measure = (geometry: BufferGeometry) => {
    let measured = ranges.get(geometry)
    if (!measured) {
      const pos = geometry.getAttribute('position')
      const normals = geometry.getAttribute('normal')
      let lo = Infinity, hi = -Infinity, closed = false
      for (let i=0; i<pos.count; i++) {
        const nz = normals.getZ(i)
        if (nz < -.99) closed = true
        if (nz <= 0) continue
        lo = Math.min(lo,pos.getZ(i))
        hi = Math.max(hi,pos.getZ(i))
      }
      // The open study mesh retains the original approved ramp.
      measured = closed && hi>=lo
        ? new Vector3(lo,Math.max(hi,lo+.00001),Math.min(1,(hi-lo)/.004))
        : new Vector3(.02,.052,1)
      ranges.set(geometry,measured)
    }
    range.value.copy(measured)
    let span = spans.get(geometry)
    if (span === undefined) {
      const pos = geometry.getAttribute('position')
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
      for (let i=0; i<pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); x0 = Math.min(x0,x); x1 = Math.max(x1,x); y0 = Math.min(y0,y); y1 = Math.max(y1,y) }
      span = Math.max(x1-x0, y1-y0)
      spans.set(geometry, span)
    }
    // Patches keep their size up to a 300 mm tile and grow with the square root of the size beyond it.
    patchScale.value = span > .31 ? Math.sqrt(.3/span) : 1
  }
  material.onBeforeRender = (_renderer,_scene,_camera,geometry) => measure(geometry)
  const depthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
  depthMaterial.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { rise, reliefRange: range })
    shader.vertexShader = riseUniforms + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n'+risePosition)
  }
  const compile = (shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]) => {
    Object.assign(shader.uniforms, {
      finishId, designSeed, columns, studio, rise, keyFall, reliefRange:range, patchScale, randomField: { value: source },
      skin: { value: maps[0] }, grain: { value: maps[1] }, fibre: { value: maps[2] }, bakeRect, bakeMode, bakeScale
    })
    shader.vertexShader = varyings + attributes + shared + parameters + riseUniforms + bakeVertex + shader.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n'+riseNormal)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n'+risePosition+vertex+locate)
      .replace('#include <project_vertex>', '#include <project_vertex>\n'+bakeProject)
    shader.fragmentShader = varyings + shared + noiseFunctions + bakeFragment + surface + shader.fragmentShader
      .replace('#include <map_fragment>', colour + pigment + arris)
      .replace('#include <normal_fragment_maps>', bump)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, .34, clamp(gloss,0.,1.));')
      .replace('#include <aomap_fragment>', occlusion)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n'+bakeOutput)
  }
  material.onBeforeCompile = compile
  const bakeMaterial = new MeshStandardMaterial({ roughness: 1, metalness: 0 })
  bakeMaterial.defines = { TILE_BAKE: '' }
  bakeMaterial.onBeforeCompile = compile
  const growMap = { value: null as GrowthField['map'] | null }, growRect = { value: new Vector4() }, growFront = { value: 0 }
  // Drawn over the same tile at the same depth: the offset keeps the two from fighting.
  const growMaterial = new MeshStandardMaterial({ roughness: 1, metalness: 0, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
  growMaterial.onBeforeCompile = shader => {
    compile(shader)
    Object.assign(shader.uniforms, { growMap, growRect, growFront })
    shader.fragmentShader = growthDeclare + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n'+growthEarly)
      .replace('#include <alphamap_fragment>', growthMask)
  }
  return {
    material,
    setLayout(seed, count) {
      designSeed.value = seed
      columns.value = Math.max(1, count)
    },
    depthMaterial,
    measure,
    setRise(v) {
      rise.value = Math.min(1, Math.max(0, v))
    },
    setKeyFalloff(x, y, perMetre) {
      const l = Math.hypot(x, y) || 1
      keyFall.value.set(x / l, y / l, perMetre)
    },
    bakeMaterial,
    setBake(rect, mode, scale) {
      bakeRect.value.copy(rect)
      bakeMode.value = mode
      bakeScale.value = scale
    },
    growMaterial,
    setGrowth(field, progress) {
      growMap.value = field.map
      growRect.value.copy(field.rect)
      growFront.value = growthFront(progress)
    },
    setStudio(on) {
      studio.value = on ? 1 : 0
    },
    setFinish(finish) {
      finishId.value = { ivory: 0, rust: 1, dark: 2 }[finish]
    },
    dispose() { release(); source.dispose(); material.dispose(); depthMaterial.dispose(); bakeMaterial.dispose(); growMaterial.dispose() }
  }
}
