// Axis-aligned furniture proposals. Integrate colour steps along each side,
// allowing small deviations for perspective and curved edges.
function profiles(data, width, height, stride, line) {
  const sums = new Float32Array(width * (height + 1))
  const row = new Float32Array(width)
  for (let y = 0; y < height; y++) {
    for (let x = 2; x < width - 1; x++) {
      let diff = 0
      for (let c = 0; c < 3; c++) {
        const i = 4 * (y * line + x * stride) + c
        const s = 4 * stride
        diff += Math.abs(data[i] + data[i+s] - data[i-s] - data[i-2*s])
      }
      row[x] = Math.min(1, Math.max(0, (diff / 6 - 4) / 26))
    }
    for (let x = 2; x < width - 2; x++) {
      let peak = row[x]
      for (let d = 1; d <= 4; d++) {
        peak = Math.max(peak, (1 - .13*d) * Math.max(row[x-d] || 0, row[x+d] || 0))
      }
      const i = x * (height + 1) + y
      sums[i+1] = sums[i] + peak
    }
  }
  return (x, a, b) => {
    const i = x * (height + 1)
    return (sums[i+b] - sums[i+a]) / (b-a)
  }
}

// A compact, consistently coloured object can be traced directly along rays.
// Reject open rays, abrupt jumps and long narrow spikes.
function trace(data,w,h,X,Y,limit) {
  const light = (x,y) => {
    const i = 4*(y*w+x)
    return (data[i]+data[i+1]+data[i+2])/3
  }
  const seed = light(X,Y), points = [], radii = []
  let area = 0
  for (let i=0;i<16;i++) {
    const angle = i*Math.PI/8, dx = Math.cos(angle), dy = Math.sin(angle)
    for (let r=1;;r++) {
      const x = Math.round(X+r*dx), y = Math.round(Y+r*dy)
      if (x<2 || y<2 || x>=w-2 || y>=h-2) return null
      if (Math.abs(light(x,y)-seed)<54) continue
      radii.push(r)
      points.push([(x+dx)/w,(y+dy)/h])
      break
    }
  }
  for (let i=0;i<16;i++) {
    const a = radii[i], b = radii[(i+1)%16]
    if (Math.max(a,b)>1.65*Math.min(a,b)) return null
    area += a*b*Math.sin(Math.PI/8)/2
  }
  return area>=w*h*.004 && area<limit && Math.min(...radii)>=6 ? points : null
}

export function findObject(data, w, h, tap, wall) {
  const X = Math.round(tap[0]*w), Y = Math.round(tap[1]*h)
  if (X<3 || Y<3 || X>=w-3 || Y>=h-3) return null
  let area = 0
  wall.forEach(([x,y],i) => {
    const [u,v] = wall[(i+1)%wall.length]
    area += x*v-y*u
  })
  // Shoelace gives twice the area. Keep at least 36% of the wall clear.
  const limit = Math.abs(area) * .5 * w * h * .64
  const vertical = profiles(data,w,h,1,w), horizontal = profiles(data,h,w,w,1)
  function propose(x,y) {
    if (x<3 || y<3 || x>=w-3 || y>=h-3) return null
    return trace(data,w,h,x,y,limit) ?? rectangle(w,h,x,y,limit,vertical,horizontal,x === X && y === Y)
  }
  const first = propose(X,Y)
  if (!first) return null
  const [l,t,r,b] = bounds(first)
  const dx = Math.max(2, Math.round((r-l)*w*.1))
  const dy = Math.max(2, Math.round((b-t)*h*.05))
  // Allow one probe to miss an edge, but require support on both axes.
  const offsets = [[-dx,0],[dx,0],[0,-dy],[0,dy]]
  let matches = 0
  for (const [u,v] of offsets) {
    const candidate = propose(X+u,Y+v)
    if (candidate?.length === first.length && overlap(first, candidate) >= .75) matches++
    if (matches === 3) return first
  }
  return null
}

function bounds(points) {
  const xs = points.map(v => v[0]), ys = points.map(v => v[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

function overlap(p,q) {
  const [l,t,r,b]=bounds(p), [x,y,u,v]=bounds(q)
  const intersection=Math.max(0,Math.min(r,u)-Math.max(l,x))*Math.max(0,Math.min(b,v)-Math.max(t,y))
  return intersection/((r-l)*(b-t)+(u-x)*(v-y)-intersection)
}

function rectangle(w,h,X,Y,limit,vertical,horizontal,primary) {
  let best = .38, box = null
  // Search for four enclosing edges. Allow a horizontal offset, favouring
  // nearby centres and edges with a relatively quiet strip outside.
  for (let a = 9; a < Math.min(w/2,Math.min(X,w-X)*1.8); a++) {
    for (const shift of [0, -.2, .2, -.4, .4, -.6, .6]) {
      const cx = X + Math.round(shift*a)
      if (cx-a<3 || cx+a>=w-2) continue
      for (let b = Math.max(8,Math.ceil(a/4)); b < Math.min(Y,h-Y)-2 && b <= a*4; b++) {
        if (4*a*b > limit || 4*a*b < w*h*.004) continue
        const l = cx-a, r = cx+a, t = Y-b, bottom = Y+b
        const left = vertical(l,t,bottom), right = vertical(r,t,bottom)
        const top = horizontal(t,l,r), base = horizontal(bottom,l,r)
        const outside = (
          vertical(Math.max(0, l-7), t, bottom) + vertical(Math.min(w-1, r+7), t, bottom) +
          horizontal(Math.max(0, t-7), l, r) + horizontal(Math.min(h-1, bottom+7), l, r)
        ) / 4
        if (Math.min(left,right,top,base)<.06) continue
        const score = (left+right+top+base)/4 + .25*Math.min(left,right,top,base)
          - .25*Math.abs(shift) - .55*outside + .065*Math.log(a*b/900) - .1*Math.abs(Math.log(a/b))
        if (score > best) {
          best = score
          box = [l,t,r,bottom,outside]
        }
      }
    }
  }
  if (!box || box[4] > .4) return null
  const [l,t,r,b] = box
  // Require one unambiguous edge as well as support on every side.
  const edges = [vertical(l,t,b), vertical(r,t,b), horizontal(t,l,r), horizontal(b,l,r)]
  if (Math.min(...edges) < .38 || (primary && Math.max(...edges) < .8)) return null
  // Allow projecting arms or a plinth when both lower edges have support.
  let extra = 0, strength = .46
  for (let d=1;d<Math.min(l-2,w-r-2,(r-l)*.18);d++) {
    const score = Math.min(vertical(l-d,Y,b),vertical(r+d,Y,b)) - .004*d
    if (score>strength) { extra=d; strength=score }
  }
  // Large boxes often follow the room itself. Leave those to the manual tool.
  if ((r-l+2*extra)*(b-t)>Math.min(limit, w*h*.05)) return null
  return [[l,t],[r,t],[r+extra,Y],[r+extra,b],[l-extra,b],[l-extra,Y]].map(([x,y])=>[x/w,y/h])
}
