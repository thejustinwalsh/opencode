const geometry = require("./outlines")
const slug = require("./slug")
const input = require("./slug-input")
const type = require("./type")
const optics = require("./lighting")
const { projection, STAGE_W, STAGE_H } = require("./motion")

const scene = `
const CARD = vec2f(420,620);
const STAGE = vec2f(${STAGE_W},${STAGE_H});
const GOLD = vec3f(0.94,0.74,0.43);
const AQUA = vec3f(0.32,0.94,0.90);
const VIOLET = vec3f(0.55,0.42,0.93);

fn hash(p: vec2f) -> f32 {
  return fract(sin(dot(p,vec2f(127.13,311.71)))*43758.5453);
}
fn line(d: f32, width: f32, aa: f32) -> f32 {
  return 1.0-smoothstep(max(0.0,width-aa),width+aa,abs(d));
}
fn imprint(id: u32, p: vec2f, px: vec2f, halfSize: vec2f) -> f32 {
  return outline(id,p*20.0/halfSize+20.0,px*halfSize/20.0);
}
fn ellipse(p: vec2f, px: vec2f, radii: vec2f) -> f32 {
  return imprint(oval,p,px,radii);
}
${optics}

fn stars(p: vec2f, px: vec2f, aa: f32) -> vec3f {
  let grid = p/15.0;
  let cell = floor(grid);
  let r = hash(cell);
  let point = fract(grid)-vec2f(0.18+0.64*r,0.18+0.64*hash(cell+37.0));
  let dust = line(length(point)*15.0,0.4+r*0.56,aa)*smoothstep(0.61,0.97,r);
  var bright = outline(star,(p-vec2f(91,59))*1.55+20.0,px/1.55);
  bright += outline(star,(p-vec2f(367,38))*2.3+20.0,px/2.3);
  bright += outline(star,(p-vec2f(62,112))*3.4+20.0,px/3.4);
  bright += outline(star,(p-vec2f(333,187))*3.2+20.0,px/3.2);
  return mix(AQUA,GOLD,r)*dust*0.58+vec3f(0.76,0.96,1)*bright*0.84;
}

fn racks(p: vec2f, px: vec2f, light: Light, time: f32) -> vec3f {
  let bay = (p-vec2f(39,68))/vec2f(8,6);
  if any(bay < vec2f(0)) || any(bay >= vec2f(25,20)) { return vec3f(0); }
  let cell = floor(bay);
  let bank = floor((24.0-cell.x)/5.0);
  let called = controls[1].x;
  // 25 × 20 analytic cells. The wake moves from the gold seal's side
  // through five banks, multiplying the lit depth at each bank.
  let wake = exp2(clamp(called*7.2-bank*0.54,0,5));
  let active = mix(32.0,wake,controls[1].y);
  let shimmer = 1.0-controls[1].y*0.21*(0.5+0.5*cos(time*2.3+bank*1.1));
  let revealed = mix(light.broad*light.broad*0.18,shimmer*(0.22+0.78*smoothstep(cell.y,cell.y+1.0,active)),called);
  let dotGlow = imprint(bar,(fract(bay)-0.5)*vec2f(8,6),px,vec2f(2.0,0.95));
  let rows = imprint(bar,vec2f(0,(fract(bay.y)-0.82)*6.0),px,vec2f(4,0.25));
  let rail = imprint(bar,vec2f((fract(bay.x/5.0)-0.5)*40.0,0),px,vec2f(0.28,3));
  return VIOLET*(rows+rail)*revealed*0.18
    +mix(AQUA,GOLD,step(24.0,cell.x)*step(cell.y,0.0))*dotGlow*revealed*(0.58+light.glint*0.65);
}

fn pelagic(p: vec2f, px: vec2f, aa: f32, light: Light, time: f32) -> vec3f {
  let disc = p-vec2f(270,108);
  let radius = length(disc);
  let called = controls[1].x;
  let eclipse = radius-84.0;
  let facing = saturate(0.52-dot(disc,vec2f(0.004,0.005)));
  let shadow = 1.0-ellipse(disc,px,vec2f(84));
  var col = vec3f(0.027,0.041,0.125);
  col += VIOLET*beam(length((p-vec2f(269,82))*vec2f(0.62,1)),150.0)*0.18;
  col += mix(AQUA,VIOLET,saturate(p.x/420.0))*beam(eclipse,21.0)*facing*0.44;
  col += stars(p,px,aa);
  let stripes = line(fract((p.y+p.x*0.23)/4.5)-0.5,0.08,aa/4.5);
  let darkDisc = vec3f(0.051,0.048,0.145)+stripes*vec3f(0.064,0.050,0.10)*facing;
  col = mix(darkDisc,col,shadow);
  let corona = ellipse(disc,px,vec2f(85.1))-ellipse(disc,px,vec2f(83.4));
  let coronaInk = mix(AQUA,light.tint,0.45);
  col += coronaInk*(corona*(0.45+facing+called)+called*beam(eclipse,8.0)*0.32);
  let orbit = disc+vec2f(6,-5);
  let arc = ellipse(orbit,px,vec2f(167,91))-ellipse(orbit,px,vec2f(166,90));
  col += mix(VIOLET,GOLD,called)*arc*shadow*(0.50+called*0.41);
  col += racks(p,px,light,time);
  let tide = outline(farTide,p,px);
  col = mix(col,mix(VIOLET,light.tint,0.32)*0.57,tide*0.78);

  let body = outline(whale,p,px);
  // A second coverage sample is a directional foil edge, not a bitmap stroke.
  let offset = vec2f(1.35,2.0)+controls[0].xy*4.0;
  let shifted = outline(whale,p-offset,px);
  let halo = max(shifted-body,0.0);
  col = mix(col,light.tint,halo*(0.60+0.37*light.broad));
  if body > 0.0 {
    let facet = fract((p.x-p.y*0.37)/29.0);
    let cut = floor((p.y+p.x*0.36)/23.0);
    let tone = 0.72+0.14*facet+0.14*hash(vec2f(cut,floor((p.x-p.y*0.37)/29.0)));
    var ink = mix(vec3f(0.043,0.11,0.24),vec3f(0.29,0.24,0.57),saturate((p.x-p.y)/280.0));
    ink = mix(ink,vec3f(0.35,0.76,0.86),outline(back,p,px)*0.87);
    ink = mix(ink,vec3f(0.45,0.54,0.73),outline(belly,p,px));
    ink = mix(ink,vec3f(0.18,0.31,0.52),outline(fin,p,px));
    ink = mix(ink,AQUA,outline(tail,p,px)*0.73);
    let rim = max(body-shifted,0.0);
    let groove = p.y-142.0+0.004*(p.x-330.0)*(p.x-330.0);
    let ribs = line((fract(groove/6.0)-0.5)*6.0,0.38,aa);
    ink += VIOLET*ribs*outline(belly,p,px)*0.36;
    let eye = p-vec2f(341,111);
    ink = mix(ink,vec3f(0.017,0.024,0.10),ellipse(eye,px,vec2f(7.2,5.8)));
    ink += AQUA*beam(length(eye),12.0)*0.28;
    ink += GOLD*(ellipse(eye,px,vec2f(4.8,3.8))-ellipse(eye,px,vec2f(3.2,2.3)))*0.81;
    ink += vec3f(0.89,1,1)*ellipse(eye-vec2f(1,-1),px,vec2f(1.9));
    // Interference bends again over the whale's curved, engraved enamel.
    let returnAngle = light.angle+0.15*sin(groove*0.06);
    let color = spectrum(returnAngle*24.0+light.tint.r*1.8);
    let caustic = beam(returnAngle,0.18)+0.74*beam(returnAngle+0.39,0.13)
      +(0.22+called*0.63)*beam(returnAngle-0.35,0.19);
    // Keep the enamel readable at rest. Reveal the foil as the card turns.
    let tilt = length(controls[0].xy-vec2f(-0.065*controls[1].y,0));
    let foilGain = 0.025+0.73*max(smoothstep(0.16,0.92,called),smoothstep(0.04,0.18,tilt));
    ink = ink*tone*(1.20-0.20*foilGain)+color*rim*0.77+foilGain*(color*(caustic*0.72+light.flecks*0.5)
      +vec3f(0.64,0.82,1)*light.glint*0.29);
    col = mix(col,ink,body);
  }
  col += flare(p-vec2f(342,110),0.34+0.72*light.glint+called*0.94,mix(AQUA,light.tint,0.5));
  col += flare(p-vec2f(333,187),light.glint*(0.38+called*0.44),light.tint);

  let surf = outline(crest,p,px);
  let edges = max(surf-outline(crest,p-vec2f(0,2.1),px),0.0);
  let ripple = sin(p.x*0.103+p.y*0.075);
  let surfInk = mix(vec3f(0.18,0.30,0.58),light.tint,0.35+0.28*ripple);
  col = mix(col,surfInk+AQUA*edges*0.78,surf);
  col = mix(col,mix(AQUA,light.tint,0.53)*0.71,outline(spray,p,px));
  return col+called*light.tint*(0.04*light.broad+0.11*light.glint+0.22*light.flecks);
}

${projection}

fn shade(uv: vec2f, size: vec2f, time: f32) -> vec4f {
  let stage = (uv-0.5)*STAGE;
  let drift = time*1.18;
  let pose = controls[0]+controls[1].x*controls[1].y*
    vec4f(0.032*sin(drift),0.014*cos(drift),0,3.2*sin(drift));
  let frame = projectInverse(stage,pose);
  let p = frame+CARD*0.5;
  let px = 1.0/max(fwidth(p),vec2f(0.00005));
  // Project each physical pixel onto the card's text axes. The Euclidean
  // gradient avoids broadening the edge merely because the axes rotate.
  let dx = dpdx(p);
  let dy = dpdy(p);
  let typePx = inverseSqrt(max(dx*dx+dy*dy,vec2f(0.0000000025)));
  let aa = 0.70/max(min(px.x,px.y),0.001);
  let bg = palette[4].rgb;
  let shadePoint = stage-vec2f(-42.0*pose.x,26.0+pose.w+42.0*(1.0-pose.z));
  let shadow = beam(length(shadePoint*vec2f(1,0.72))*pose.z,205.0);
  let fade = vec2f(1)-smoothstep(vec2f(0.27,0.32),vec2f(0.5),abs(uv-0.5));
  let gallery = bg*(1.0-shadow*fade.x*fade.y*0.37);
  let cover = imprint(plate,frame,px,CARD*0.5);
  if cover <= 0.0 { return vec4f(gallery,1); }
  let light = lighting(p/CARD,p,time,min(px.x,px.y),pose.xy);
  let called = controls[1].x;
  let edge = min(CARD.x*0.5-abs(frame.x),CARD.y*0.5-abs(frame.y));
  let rail = 1.0-smoothstep(12.5,14.0,edge);
  let thread = sin((p.x+p.y)*0.15)*6.5;
  let etchA = line(edge-8.3-thread,0.42,aa);
  let etchB = line(edge-8.3+thread,0.42,aa);
  let rule = imprint(plate,frame,px,CARD*0.5-17.0)-imprint(plate,frame,px,CARD*0.5-18.0);
  let bevel = cover-imprint(plate,frame,px,CARD*0.5-2.0);
  let cut = 0.18+0.62*beam(edge-3.8,2.0)+0.33*beam(edge-11.4,1.1);
  let strike = dot(sign(frame),controls[0].xy*vec2f(1,-1));
  let metal = gild(light,saturate(cut+strike));
  let paper = palette[0].rgb;
  let border = palette[1].rgb;
  var col = mix(mix(paper,metal,0.024*light.broad),metal,rail);
  col += rail*(etchA+etchB)*(GOLD*0.14+light.tint*light.broad*0.39);
  col = mix(col,gild(light,0.66-strike),bevel);
  col = mix(col,border,rule*0.85);
  col += flare(p-vec2f(386,9),beam(light.angle,0.21)*0.69,GOLD);
  let window = p-vec2f(210,292);
  let opening = imprint(plate,window,px,vec2f(187,153));
  if opening > 0.0 {
    let artwork = pelagic(p-vec2f(0,139)+controls[0].xy*7.0,px,aa,light,time);
    col = mix(col,artwork,opening);
  }
  let windowRim = imprint(plate,window,px,vec2f(188.5,154.5))-opening;
  col = mix(col,gild(light,0.78),windowRim);
  let sealPoint = p-vec2f(363,82);
  let stamp = sealPoint*0.95+20.0;
  let sealOuter = outline(seal,stamp,px/0.95);
  let sealInner = outline(seal,(stamp-20.0)*1.19+20.0,px/(0.95*1.19));
  col += GOLD*called*beam(length(sealPoint),24.0)*0.25;
  let emboss = beam(sealPoint.x+sealPoint.y-11.0*light.angle,11.0);
  col = mix(col,gild(light,0.19+0.37*emboss+0.23*called),sealInner);
  col = mix(col,gild(light,0.80),max(sealOuter-sealInner,0.0));
  let sigil = outline(star,(stamp-20.0)*1.67+20.0,px/(0.95*1.67));
  col = mix(col,gild(light,0.83),sigil);
  col += flare(sealPoint,light.glint*0.60+called*0.83+max(controls[1].z,0.0)*0.59,GOLD);
  let footer = imprint(bar,p-vec2f(210,565),px,vec2f(180,0.58));
  return vec4f(mix(gallery,typography(mix(col,border,footer),p,typePx,light),cover),1.0);
}
`

// Fit the host's 16 KiB ABI without obscuring the maintained WGSL. Rename
// local/internal declarations consistently; shade and host bindings stay fixed.
function compact(wgsl) {
  const source = wgsl.replace(/\/\/[^\n]*/g,"")
  const names = new Map()
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
  const types = { vec2f: "V", vec3f: "W", vec4f: "X", vec2u: "Y", vec4u: "Z" }
  const local = /\b(?:fn|struct|let|var|const)\s+([A-Za-z]\w{3,})|\b([A-Za-z]\w{3,})\s*:/g
  const word = /\b[A-Za-z]\w*\b/g
  const counts = new Map()
  for (const [name] of source.matchAll(word)) counts.set(name, (counts.get(name) ?? 0) + 1)
  const locals = new Set(Array.from(source.matchAll(local), ([,decl,prop]) => decl || prop))
  locals.delete("shade")
  // Spend the shortest aliases on the most-used identifiers. Skip existing
  // tokens so hand-written names in the source cannot collide with aliases.
  let index = 0
  for (const name of [...locals].sort((a,b) => counts.get(b)-counts.get(a))) {
    let short
    do {
      short = `q${index < 52 ? "" : alphabet[Math.floor(index/52)]}${alphabet[index%52]}`
      index++
    } while (counts.has(short))
    names.set(name, short)
  }
  const aliases = Object.entries(types).map(([long,short]) => `alias ${short}=${long};`).join("")
  return aliases + source
    .replace(word,(name) => types[name] || names.get(name) || name)
    .replace(/\s+/g," ")
    .replace(/\s*([{};,:()])\s*/g,"$1")
    .replace(/\s*([+=*/&|<>!])\s*/g,"$1")
    .replace(/\b(\d+)\.0\b/g,"$1.")
    .replace(/(?<![\w.])0\.(\d+)/g,".$1")
    .trim()
}

module.exports = compact(geometry + slug + input + type.source + scene)
