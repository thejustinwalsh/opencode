const atlas = require("./type-data")

function bindType(images) {
  if (typeof images?.FromRgba !== "function") return null
  const bytes = new Uint8Array(atlas.width*atlas.height*4)
  const view = new DataView(bytes.buffer)
  atlas.words.forEach((word, i) => view.setUint32(i*4, word, true))
  const image = images.FromRgba(bytes, atlas.width, atlas.height)
  return image == null ? null : { name: "fontAtlas", type: "texture2d", encoding: "data", image }
}

const lineData = (index) => atlas.rows.map((row) => `vec4f(${row[index].join(",")})`).join(",")
const source = `
const typeRows = array(${lineData(0)});
const typeBounds = array(${lineData(1)});

fn fontWord(index: u32) -> u32 {
  let coord = vec2u(index % ${atlas.width}u,index / ${atlas.width}u);
  let bytes = vec4u(round(textureLoad(fontAtlas,vec2i(coord),0)*255.0));
  return bytes.x | bytes.y<<8u | bytes.z<<16u | bytes.w<<24u;
}
fn fontPoint(word: u32) -> vec2f {
  return vec2f(f32(bitcast<i32>(word<<16u)>>16),f32(bitcast<i32>(word)>>16))/${atlas.em}.0;
}
fn fontCurve(entry: u32) -> SlugShaderCurve {
  let at = fontWord(entry);
  return SlugShaderCurve(fontPoint(fontWord(at)),fontPoint(fontWord(at+1u)),fontPoint(fontWord(at+2u)));
}
fn typeCoverage(base: u32, p: vec2f, px: vec2f, margin: vec2f) -> f32 {
  let lo = fontPoint(fontWord(base));
  let hi = fontPoint(fontWord(base+1u));
  if any(p<lo-margin) || any(p>hi+margin) { return 0.0; }
  let scale = ${atlas.bandCount}.0/(hi-lo);
  let head = 0x80000000u+base+2u;
  return glyphSlugRender(vec4u(0u,head,head+${atlas.bandCount}u,65536u),
    vec2u(${atlas.bandCount}u),vec4f(scale,-lo*scale),p,px);
}

fn foilInk(ink: vec3f,light: Light,coverage: f32) -> vec3f {
  // Broad diffraction and the specular return share the card's incidence.
  // Reflect only inside the printed glyph and away from the paper luminance.
  let brightInk = dot(ink,vec3f(0.213,0.715,0.072)) >
    dot(palette[0].rgb,vec3f(0.213,0.715,0.072));
  let hue = spectrum(light.angle*21.0+0.6);
  let prism = select(min(ink,hue*0.30),max(ink,0.37+hue*0.63),brightInk);
  let shine = select(min(ink,vec3f(0.22,0.12,0.035)),max(ink,vec3f(1,0.95,0.72)),brightInk);
  let reflected = mix(mix(ink,prism,saturate(light.broad*0.72)),shine,saturate(light.glint*0.78));
  return mix(ink,reflected,smoothstep(0.55,1.0,coverage));
}
fn typography(col: vec3f,p: vec2f,px: vec2f,light: Light) -> vec3f {
  let margin = 0.501/px;
  var result = col;
  for (var k=0u;k<${atlas.rows.length}u;k++) {
    let row = typeRows[k];
    let ext = typeBounds[k];
    let local = p-row.xy;
    let bins = floor((local.x+vec2f(-margin.x,margin.x))/${atlas.bin}.0);
    if local.y<ext.z-margin.y || local.y>ext.w+margin.y || bins.y<ext.x || bins.x>ext.y { continue; }
    let span = vec2u(clamp(bins,vec2f(ext.x),vec2f(ext.y))-ext.x)+u32(row.w);
    let first = fontWord(span.x)&65535u;
    let end = fontWord(span.y)>>16u;
    var coverage = 0.0;
    for (var i=first;i<end;i++) {
      let placement = fontWord(i);
      let point = (local-vec2f(f32(placement>>16u)/64.0,0.0))/row.z;
      coverage = max(coverage,typeCoverage(placement&65535u,point,px*row.z,margin/row.z));
    }
    let smallLabel = k==0u || k==2u || k==3u || k==7u;
    var ink = mix(palette[2].rgb,palette[3].rgb,select(0.0,0.24,smallLabel));
    if k==1u || k==4u { ink = foilInk(ink,light,coverage); }
    result = mix(result,ink,coverage);
  }
  return result;
}
`

module.exports = { bindType, source }
