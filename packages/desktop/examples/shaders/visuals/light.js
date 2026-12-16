// Signed distance in physical pixels. Integrate a one-pixel box over the
// stroke's two boundaries so subpixel filaments fade rather than snap.
const optics = `
fn stroke(d: f32, radius: f32) -> f32 {
  return clamp(radius + 0.5 - d, 0.0, 1.0) - clamp(0.5 - radius - d, 0.0, 1.0);
}
fn air(d: f32, width: f32) -> f32 {
  let u = d / width;
  return 1.0 / (1.0 + u*u);
}
fn halo(d: f32, width: f32) -> f32 {
  return air(d,width)*(1.0-smoothstep(2.0,3.0,abs(d)/width));
}
fn rgb24(value: f32) -> vec3f {
  let bits = u32(value);
  return vec3f(vec3u(bits >> 16u, (bits >> 8u) & 255u, bits & 255u))/255.0;
}
fn dye(k: f32) -> vec3f {
  return rgb24(inks[2][u32(clamp(k,0.0,3.0))]);
}
// Coverage, not emission: the same pigment can brighten dark paper or
// darken light paper. Clamp overlap, never tone-map the background.
fn paint(under: vec3f, ink: vec3f, amount: f32) -> vec3f {
  return mix(under,ink,clamp(amount,0.0,1.0));
}
fn beacon(under: vec3f, d: f32, ink: vec3f, phase: f32, gain: f32, unit: f32, opacity: f32) -> vec3f {
  let r = unit * (3.0 + gain * 3.0);
  let wave = abs(d - r - (5.0 + phase * 34.0)*unit);
  let pigment = halo(d,r*2.4)*0.46 + stroke(abs(d-r-unit*3.0),unit*0.65)
    + stroke(wave,unit*0.8)*(1.0-phase)*0.8 + stroke(d,r);
  let color = paint(under,ink,clamp(pigment,0.0,1.0)*opacity);
  return paint(color,rgb24(inks[1].z),stroke(d,r*0.44)*opacity);
}
`

function instrument(relay) {
  return (
    optics +
    `
const live = ${relay};
fn elapsed(time: f32) -> f32 {
  return time * controls[0].z + controls[0].w;
}`
  )
}

const radar = `
fn shade(uv: vec2f, size: vec2f, time: f32) -> vec4f {
  let clock = elapsed(time);
  let beat = clock*5.0;
  let unit = clamp(min(size.x,size.y)/620.0,0.8,2.8);
  let aspect = clamp(size.x/size.y,0.78,1.68);
  let scale = vec2f(aspect,1.0);
  let p = (uv-0.5)*size / scale;
  let radius = min(size.x/aspect,size.y)*0.435;
  let r = length(p);
  let q = r/radius;
  let angle = atan2(p.y,p.x+0.001)/6.2831853;
  let sweep = fract(clock*0.104-angle+0.84+0.5)-0.5;
  let accent = rgb24(inks[1].w);
  let text = rgb24(inks[1].z);
  let border = rgb24(inks[1].y);
  let mask = 1.0-smoothstep(0.97,1.07,q);
  var col = inks[0].rgb;
  let ring = abs(fract(q*5.0+0.5)-0.5)*radius/5.0;
  let tick = abs(fract(angle*120.0+0.5)-0.5)*radius*0.05236;
  let major = abs(fract(angle*12.0+0.5)-0.5)*radius*0.5236;
  col = paint(col,border,(stroke(ring,0.55)+stroke(major*q,0.45)*0.58)*mask);
  col = paint(col,accent,(exp2(-abs(sweep)*select(22.0,320.0,sweep<0.0))*0.23
    + stroke(abs(sweep)*r*6.283,unit*0.65)*0.76)*mask);
  col = paint(col,border,stroke(tick,0.65) * (0.55 + 0.45*stroke(major,1.0))
    * stroke(abs(r-radius*1.035),radius*0.012 + stroke(major,1.0)*radius*0.011));
  let front = fract(clock*0.21+0.42);
  col = paint(col,accent,(1.0-front)*0.48*halo(r-radius*front,2.0*unit));

  for (var i = 1; i <= i32(controls[0].x); i++) {
    let node = points[i-1];
    let tip = node.xy*radius;
    let span = length(tip);
    let axis = tip/span;
    let x = dot(p,axis)/span;
    let y = dot(p,vec2f(-axis.y,axis.x));
    let focus = select(0.61,1.0,f32(i)==controls[0].y);
    let age = beat-node.z;
    let check = beat-node.w;
    let calls = step(10.0,age)+step(-6.0,check);
    let activity = select(node.z,0.2+calls*0.4,live);
    var phase = fract(clock*(0.16+activity*0.32)+f32(i)*0.38197);
    var ink = dye(node.w);
    var reach = 1.0;
    var flare = 0.0;
    if (live) {
      reach = smoothstep(0.0,4.0,age);
      ink = dye(select(select(2.0,0.0,age>=4.0),select(1.0,3.0,check>=5.0),check>=0.0));
      phase = fract((age-4.0)/6.0);
      if (age<4.0) { phase = reach; }
      if (check>=0.0) { phase = 1.0-smoothstep(0.0,5.0,check); }
      flare = air(age-4.0,1.3)+air(check,1.4)+air(check-5.0,1.0);
    }
    let d = length((p-tip)*scale);
    let arrival = select(1.0,smoothstep(2.8,4.0,age),live);
    let envelope = arrival*(1.0-smoothstep(48.0,88.0,d/unit));
    if (envelope > 0.0) {
      let pulse = select(phase,fract((age-4.0)/9.0),live);
      col = paint(col,ink,envelope*(stroke(abs(d-unit*17.0),unit)*step(0.9,focus)
        + flare*halo(d,unit*21.0)*0.42));
      col = beacon(col,d,ink,pulse,activity,unit,envelope*(0.47+focus*0.53));
    }
    if (x < 0.0 || x > 1.0 || abs(y)>span*0.29+unit*42.0) { continue; }
    // Quadratic Bezier in its chord frame. Normalize implicit error by
    // the gradient in screen space, including elliptical projection.
    let bend = select(0.5+activity*0.5,0.74,live);
    let slope = bend*(1.0-2.0*x);
    let normal = (vec2f(-axis.y,axis.x)-axis*slope)/scale;
    let dist = abs(y-span*bend*x*(1.0-x))/length(normal);
    let comet = air(x-phase,0.075)*(1.0-smoothstep(0.9,1.0,x));
    let gate = 1.0-smoothstep(reach-0.012,reach+0.012,x);
    col = paint(col,ink,gate*focus*(stroke(dist,unit*(0.94+comet))
      + halo(dist,unit*6.0)*(0.24+comet*0.38)));
    col = paint(col,text,gate*focus*comet*stroke(dist,unit*0.48)*0.46);
    if (live) {
      let head = tip*phase+vec2f(-tip.y,tip.x)*bend*phase*(1.0-phase);
      let distanceToHead = length((p-head)*scale)/unit;
      col = paint(col,ink,halo(distanceToHead,9.0)*smoothstep(0.0,0.15,phase)
        *(1.0-smoothstep(0.89,1.0,phase))*0.56);
    }
  }
  let core = length(p*scale);
  col = paint(rgb24(inks[0].w),col,smoothstep(20.0,23.0,core/unit));
  col = paint(col,accent,halo(core,16.0*unit)*0.46 + stroke(abs(core-22.0*unit),unit));
  col = paint(col,text,stroke(core,7.0*unit));
  if (live) {
    let arc = fract(angle+0.25);
    let lock = smoothstep(51.0,79.0,beat);
    col = paint(col,mix(dye(1.0),dye(3.0),lock),halo(core,unit*44.0)*0.23
      + stroke(abs(core-unit*29.0),unit*1.3)*step(arc,lock));
  }
  return vec4f(col,1.0);
}`

const trajectory = `
fn shade(uv: vec2f, size: vec2f, time: f32) -> vec4f {
  let clock = elapsed(time);
  let unit = clamp(min(size.x,size.y)/420.0,0.8,2.5);
  let x = (uv.x-0.06)/0.88;
  let lane = floor(uv.y*4.0);
  let h = size.y*0.25;
  let y = (fract(uv.y*4.0)-0.58)*h;
  let width = size.x*0.88;
  let ink = dye(lane);
  let text = rgb24(inks[1].z);
  var col = inks[0].rgb;
  let edge = smoothstep(-0.065,0.01,x)*(1.0-smoothstep(0.99,1.065,x));
  let grid = abs(fract(x*10.0+0.5)-0.5)*width/10.0;
  col = paint(col,rgb24(inks[1].x),stroke(grid,0.48)*edge);
  let selected = points[i32(controls[0].y)-1];
  let playhead = select(selected.x,clock/16.0,live);
  let cursor = (x-playhead)*width;
  let trail = select(1.0,1.0-smoothstep(-unit,unit,cursor),live);
  col = paint(col,rgb24(inks[1].w),edge*(stroke(abs(cursor),0.7*unit)*0.77+halo(cursor,unit*9.0)*0.16));
  let laneFade = smoothstep(0.0,0.15,min(fract(uv.y*4.0),1.0-fract(uv.y*4.0)));
  let ground = col;
  col = paint(col,ink,edge*halo(cursor,unit*42.0)*trail*0.13);
  var amplitude = 0.0;
  var slope = 0.0;
  var nearest = width;
  var duration = 0.0;
  var count = 0.0;
  var flash = 0.0;
  var selectedHeight = 0.0;
  for (var i = 1; i <= i32(controls[0].x); i++) {
    let e = points[i-1];
    if (e.y != lane) { continue; }
    count += 1.0;
    let dx = (x-e.x)*width;
    let age = clock*5.0-e.w;
    let weight = select(1.0,smoothstep(0.0,1.25,age),live);
    if (live) { flash += air(dx,12.0*unit)*air(age-0.65,1.4); }
    nearest = min(nearest,abs(dx));
    if (x >= e.x && x < e.z) { duration = 1.0; }
    // Compact cubic lobes with zero slope at both ends. Sum encounters
    // before compressing the height, preserving close clusters.
    let span = width*0.036+unit*13.0;
    let atMark = min(1.0,abs(selected.x-e.x)*width/span);
    selectedHeight += weight*(1.0-atMark)*(1.0-atMark)*(1.0+2.0*atMark);
    let u = abs(dx)/span;
    if (u < 1.0) {
      amplitude += weight*(1.0-u)*(1.0-u)*(1.0+2.0*u);
      slope += weight*6.0*sign(dx)*u*(u-1.0)/span;
    }
  }
  let k = 1.0/(1.0+amplitude);
  let rise = h*0.43*(1.0-k);
  let gradient = slope*h*0.43*k*k;
  let d = abs(y+rise)*inverseSqrt(1.0+gradient*gradient);
  let travel = fract(clock*(0.095+min(count,20.0)*0.005)+lane*0.21+0.17);
  let head = air(x-select(travel,playhead,live),0.049)*step(0.5,count);
  let echo = abs(y-rise*0.46-6.0*unit);
  let gain = select(0.13,1.0,count>0.0);
  col = paint(col,rgb24(inks[1].y),edge*stroke(abs(y),0.55)*0.68);
  let fill = smoothstep(-rise-unit*2.0,-rise+unit*2.0,y)*(1.0-smoothstep(0.0,h*0.12,y));
  col = paint(col,ink,edge*gain*trail*(stroke(d,unit*(1.08+head))
    + halo(d,unit*5.0)*(0.24+head*0.42)
    + fill*(0.13+0.28*halo(y+rise,h*0.12)) + flash*halo(y+rise,unit*17.0)*0.53
    + stroke(echo,0.66*unit)*0.36 + halo(d,h*0.19)*0.09
    + duration*stroke(abs(y-h*0.21),unit*1.6)));
  col = paint(col,text,edge*gain*trail*head*stroke(d,unit*0.47)*0.46);
  let dotD = length(vec2f(nearest,y+rise));
  col = paint(col,ink,halo(dotD,6.0*unit)*0.51+stroke(dotD,3.1*unit));
  col = paint(col,text,stroke(dotD,1.45*unit));
  if (selected.y == lane || live) {
    let mark = length(vec2f((x-selected.x)*width,y+h*0.43*selectedHeight/(1.0+selectedHeight)));
    let tip = length(vec2f(cursor,y+rise));
    col = paint(col,ink,halo(tip,unit*12.0)*0.63);
    col = paint(col,text,stroke(tip,unit*3.0));
    if (selected.y == lane) {
      col = beacon(col,mark,ink,fract(clock*0.58),0.5,unit,1.0-smoothstep(h*0.22,h*0.32,mark));
    }
  }
  return vec4f(mix(ground,col,laneFade),1.0);
}`

module.exports = {
  radar: instrument(false) + radar,
  trajectory: instrument(false) + trajectory,
  relay: { radar: instrument(true) + radar, trajectory: instrument(true) + trajectory },
}
