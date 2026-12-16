// Artwork passes one unsorted band by value. The high bit marks font header
// addresses; the separate font reference namespace starts at 65536.
module.exports = `
fn loadHeader(index: u32) -> u32 {
  if index >= 0x80000000u { return fontWord(index & 65535u); }
  return index;
}
fn unpackPoint(word: u32) -> vec2f {
  return vec2f(f32(word & 65535u),f32(word >> 16u))*0.5;
}
fn loadBandCurve(entry: u32) -> SlugShaderCurve {
  if entry >= 65536u { return fontCurve(entry-65536u); }
  let i=entry*2u;
  return SlugShaderCurve(unpackPoint(pathPoints[i]),unpackPoint(pathPoints[i+1u]),unpackPoint(pathPoints[i+2u]));
}
fn filled(header: u32, base: u32, p: vec2f, px: vec2f) -> f32 {
  return glyphSlugRender(vec4u(0,header,header,base),vec2u(1),vec4f(0),p,px);
}
fn outline(id: u32, p: vec2f, px: vec2f) -> f32 {
  let box=pathBounds[id];
  let margin=0.501/px;
  if any(p < box.xy-margin) || any(p > box.zw+margin) { return 0.0; }
  return filled(pathHeaders[id],0u,p,px);
}
`
