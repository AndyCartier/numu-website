/** Brown: fully mature growth. Runs inside pigment.ts, which defines every name used here. */
export const BROWN_FAR = { mean: [0.135, 0.068, 0.043], soft: 0.15 }
export const brown = `
      vec4 broad = fieldAt(origin.yx*.7 + bent*vec2(.55,1.1) + 9.);
      vec4 lobe = fieldAt(origin + bent*4.4 + 23.);
      vec4 lace = fieldAt(origin.yx + bent*9. + 51.);
      float grain = (fine.r*.55 + speck*.8)*(1.-.35*chipVis) + (chip.z-.5)*.4*chipVis;
      // Lacquered sheets: red brown to mahogany, plum where it is oldest.
      vec4 broadC = fieldAt(origin.yx*.7 + centre.xy*vec2(.35,.7) + 9.);
      float A = (broad.g-broadC.g*.5)*1.1 + (large.b-centre.b*.4)*.6 + lobe.r*.55 + lace.g*.34 + .1 + (ripe-.5)*.42 + (strength-.5)*.12;
      float deepA = smoothstep(-.3,.22,A + grain*.45);
      float plumA = smoothstep(.2,.52,A + lace.r*.3 + grain*.6 + pool*.12);
      float mottle = clamp(.5 + lace.a*.9 + grain*.75,0.,1.);
      vec3 russet = mix(vec3(.085,.027,.011), vec3(.25,.088,.027), mottle);
      vec3 mahogany = mix(vec3(.024,.008,.007), vec3(.092,.026,.014), mottle);
      vec3 plum = mix(vec3(.012,.007,.009), vec3(.036,.017,.017), mottle);
      vec3 c = mix(mix(russet,mahogany,deepA), plum, plumA*.85);
      // Amber pools, clear and glowing, where the skin is thin over the straw.
      float P = lobe.b*.8 + (broad.a-broadC.a*.7)*1.0 + (large.a-centre.a*.6)*.4 + lace.b*.22 - (ripe-.5)*.42 - .2 + pool*.08;
      float amberA = smoothstep(-.02,.2,P + grain*.4);
      float honeyA = smoothstep(.17,.42,P + grain*.55);
      vec3 amber = mix(vec3(.21,.082,.018), vec3(.40,.19,.046), mottle);
      vec3 honey = mix(vec3(.44,.235,.066), vec3(.62,.41,.16), mottle);
      c = mix(c, amber, amberA*.9);
      c = mix(c, honey, honeyA*.85);
      // Pale growth in torn patches: gathered by a broad field, broken up flake by flake.
      float T = (large.r-centre.r*.6)*.8 + (broad.b-broadC.b*.7)*.9 + mid.g*.6 + lobe.g*.35 + lace.r*.42 - (ripe-.5)*.2 - .11 - .05*(1.-chipVis) + crown*.1 - pool*.05 + (extent-.5)*.1;
      float density = smoothstep(-.12,.3,T);
      // Each flake or grain decides for itself: solid only in the heart of a patch, pepper and salt around it.
      float torn = smoothstep(.5-.14,.5+.14, density*.8 + grain*1.6 - .04)*smoothstep(.03,.25,density);
      // The skin itself is granular: fibres show through the lacquer, tan ones and near-black ones.
      float fleck = chip.y*chipVis;
      c *= mix(1., .3+1.45*chip.x, fleck*.85);
      c = mix(c, mix(vec3(.30,.15,.06),vec3(.50,.33,.17),chip.z), fleck*step(.87,chip.x)*.6);
      c *= max(.35, 1.+grain*1.1);
      vec3 pale = mix(vec3(.10,.076,.06), g*vec3(.90,.88,.845), clamp(.12+.95*mottle*density+1.05*(chip.x-.5)*chipVis+grain*.7,0.,1.));
      // Dark skin shows in the gaps, so the patch is a crust and not paint.
      c = mix(c, pale, torn*.9);
      // Few single crumbs away from the patches.
      float crumb = smoothstep(.40,.5, lace.b*.45 + speck*.6 + fine.g*.4)*(1.-density);
      c = mix(c, vec3(.55,.40,.24), crumb*.7);
      float up = max(torn,crumb*.8);
      heightM += up*.0003 - honeyA*.00006;
      diffuseColor.rgb = c;
      flakeRelief = mix(.5, 1., up);
      gloss = (1.-up)*mix(.55,.88,deepA)*(1.-.35*honeyA);
`
