module.exports = `
fn beam(x: f32, width: f32) -> f32 {
  let bend = x/width;
  return exp2(-bend*bend);
}
fn spectrum(phase: f32) -> vec3f {
  return 0.58+0.41*cos(phase+vec3f(0,2.09,4.19));
}

struct Light {
  tint: vec3f,
  broad: f32,
  glint: f32,
  flecks: f32,
  angle: f32,
}
fn lighting(uv: vec2f, p: vec2f, time: f32, px: f32, angle: vec2f) -> Light {
  let tilt = angle*vec2f(2.4,-2.6);
  let rock = sin(0.59*time+0.27)*controls[1].y;
  // Card-space incidence on a bowed diffraction grating. A secondary
  // return on either side leaves dark troughs between bright color orders.
  let xy = uv-0.5;
  let incidence = dot(xy,vec2f(1.0,0.68)+tilt.yx*vec2f(0.31,-0.39))
    +0.24*sin(xy.y*6.5+xy.x*2.2)-0.58*rock+dot(tilt,vec2f(0.53,0.31));
  let broad = beam(incidence,0.18)+0.60*beam(incidence+0.42,0.14);
  let glint = beam(incidence-0.035,0.046)+0.65*beam(incidence+0.39,0.039);
  let groove = sin(p.x*0.70+p.y*0.79+2.2*sin(p.y*0.062));
  let resolved = smoothstep(0.42,0.86,px);
  let phase = incidence*18.0+groove*resolved*0.95+dot(tilt,vec2f(1.5,-2.6));
  let cell = floor(vec2f(p.x+p.y*0.86,p.y-p.x*0.22)/vec2f(3.3,2.4));
  let facet = hash(cell);
  let flash = beam(incidence+facet-0.56,0.14);
  return Light(spectrum(phase),broad,glint,resolved*facet*facet*flash,incidence);
}

// Known specular emitters: tinted scatter, a diffraction cross and a small
// white core. No framebuffer sampling; the halo falls off inside its bounds.
fn flare(p: vec2f, gain: f32, tint: vec3f) -> vec3f {
  let radius = length(p);
  if radius > 65.0 { return vec3f(0); }
  let cross = beam(p.x,27.0)*beam(p.y,0.91)+beam(p.y,15.0)*beam(p.x,0.82);
  return gain*(tint*(0.24*beam(radius,21.0)+0.37*cross)+0.79*beam(radius,2.0));
}

fn gild(light: Light, relief: f32) -> vec3f {
  let gold = mix(vec3f(0.38,0.15,0.035),vec3f(1.0,0.81,0.39),relief);
  let prism = light.tint*(0.47*light.broad+0.29*light.flecks);
  return gold+prism+vec3f(1,0.91,0.72)*light.glint*(0.24+0.45*relief);
}
`
