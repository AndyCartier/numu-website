/** Orange: mostly white skin with honey, orange and light brown stains. Runs inside pigment.ts, which defines every name used here. */
export const ORANGE_FAR = { mean: [0.52, 0.42, 0.29], soft: 0.12 }
export const orange = `
      // Broad drifts along the tile's own direction, then ragged lobes, then single flakes.
      float age = clamp(ripe,-.5,1.);
      vec4 broad = fieldAt(origin.yx*.7 + bent*vec2(.42,1.05) + 9.);
      vec4 lobe = fieldAt(origin + bent*3.7 + 23.);
      vec4 lace = fieldAt(origin.yx + bent*9.5 + 51.);
      // Most of the drift field's own level at the tile centre is taken away, so no tile comes out bare or solid.
      vec4 broadC = fieldAt(origin.yx*.7 + centre.xy*vec2(.26,.66) + 9.);
      float body = (broad.r-broadC.r*.7)*1.25 + (large.g-centre.g*.6)*.75;
      float ragged = lobe.g*.42 + mid.r*.3 + lace.r*.3 + small.b*.18;
      // Small satellites thrown off the main drift; they need some drift nearby.
      float spots = smoothstep(.22,.42,lobe.a + lace.b*.45 + broad.r*.3)*.3;
      float level = mix(-.62,.1,smoothstep(-.5,1.,age)) + (extent-.5)*.13;
      float D = body + ragged + spots + level + pool*.12 - crown*.06;
      float grain = (fine.r*.5 + speck*.75)*(1.-.35*chipVis) + (chip.z-.5)*.34*chipVis;
      // Age rings: a wide pale honey bloom, orange inside it, light brown in the core.
      float bloom = smoothstep(-.32,.16,D + grain*.35);
      float amberA = smoothstep(-.03,.17,D + grain*.75);
      float coreA = smoothstep(.13,.36,D + grain*1.05 - .16*(1.-max(age,0.)) + lace.g*.35);
      vec3 honeyC = vec3(.70,.475,.215), orangeC = vec3(.50,.19,.045), coreC = vec3(.17,.062,.026);
      float mottle = clamp(.5 + lace.a*.9 + grain*.8,0.,1.);
      honeyC *= mix(.9,1.08,mottle);
      mottle = clamp(mottle + mid.a*.8 + small.r*.5,0.,1.);
      orangeC = mix(orangeC*.6, vec3(.64,.31,.095), mottle*.75);
      coreC = mix(coreC*.62, vec3(.30,.135,.05), mottle*.8);
      vec3 c = g;
      float fleck = chip.y*chipVis;
      // The young stain is a glaze: the skin's own light and dark stay visible through it.
      c = mix(c, honeyC*(.45+.6*lum), bloom*.62);
      c = mix(c, orangeC*(.6+.42*lum)*(1.+(chip.x-.5)*.7*fleck), amberA*.86);
      c = mix(c, coreC, coreA*.88);
      // White growth lies over the stain in torn scraps.
      float scrap = smoothstep(.2,.4, lace.r*.5 + speck*.6 + fine.b*.45 + mid.a*.35)*(1.-.5*pool);
      c = mix(c, g*vec3(1.02,.99,.93), scrap*amberA*.62);
      // Bare flakes along the edges of a stain pick up its colour first.
      // Dark specks: old flakes in the stain.
      c = mix(c, coreC*.55, amberA*chip.y*chipVis*step(.86,chip.x)*.75);
      float edge = bloom*(1.-amberA);
      c = mix(c, mix(honeyC,orangeC,.55), edge*chip.y*chipVis*step(.72,chip.x)*.7);
      heightM += scrap*amberA*.00016 - coreA*.00008;
      diffuseColor.rgb = c;
      flakeRelief = max(flakeRelief, amberA*.9);
      gloss = coreA*(1.-scrap)*.14;
`
