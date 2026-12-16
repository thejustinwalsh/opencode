// Emits generated data to stdout. See README.md for safe regeneration.
import { resolve } from "node:path"
import copy from "./copy.js"

async function pinned(file, sha256) {
  const bytes = await Bun.file(file).arrayBuffer()
  if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== sha256) {
    throw new Error(`Unexpected input: ${file}`)
  }
  return bytes
}

if (!Bun.argv[2]) throw new Error("Pass the opentype.js 1.3.4 CommonJS distribution.")
const parser = resolve(Bun.argv[2])
await pinned(parser, "aca3813e716a07e06c2e32c736d841508b15451cf39483f289acbd879c64d09f")
const { parse } = await import(parser).then((module) => module.default)
const fonts = new Map()
for (const [weight, hash] of [
  [500, "9b42c108da48b5ed55a3072e815ffee2d271562e6c0dd6998910e8f9c09e0a3d"],
  [700, "7c5ed5655730de337704d3fc94628515cd7e3d8d32368871709bf56ac0397e7a"],
]) {
  fonts.set(weight, parse(await pinned(`${import.meta.dir}/fonts/inter-latin-${weight}-normal.woff`, hash)))
}

const texels = []
const textureWidth = 128
const bands = 4
const em = 16384 // signed fixed point; preserves TrueType's implicit midpoints
const bin = 4 // horizontal layout lookup in card units

function pair(low, high) {
  return ((low & 65535) | ((high & 65535) << 16)) >>> 0
}

function quadratics(commands, unitsPerEm) {
  const point = (x, y) => [Math.round(x*em/unitsPerEm), Math.round(-y*em/unitsPerEm)]
  const result = []
  let start, cursor
  function line(end) {
    if (cursor[0] === end[0] && cursor[1] === end[1]) return
    result.push([cursor, cursor.map((v,i) => Math.round((v+end[i])/2)), end])
    cursor = end
  }
  const draw = {
    M(c) { start = cursor = point(c.x, c.y) },
    L(c) { line(point(c.x, c.y)) },
    Q(c) {
      const end = point(c.x, c.y)
      result.push([cursor, point(c.x1, c.y1), end])
      cursor = end
    },
    Z() { line(start) },
  }
  for (const c of commands) {
    if (!Object.hasOwn(draw,c.type)) throw new Error(`Expected quadratic TrueType outlines, got ${c.type}`)
    draw[c.type](c)
  }
  return result
}

function extrema(points, axis) {
  return [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]
}

function writeBands(base, [lo,hi], limits, refs) {
  for (let j=0; j<bands; j++) {
    const a = lo+(hi-lo)*j/bands
    const b = lo+(hi-lo)*(j+1)/bands
    const start = texels.length
    // The control hull is conservative; exact subdivision is unnecessary.
    texels.push(...refs.filter((_,i) => limits[i][0] <= b && limits[i][1] >= a))
    const count = texels.length-start
    if (count > 512) throw new Error("Glyph band exceeds the Slug loop limit")
    texels[base+j] = pair(start,count)
  }
}

function writeGlyph(font, glyph) {
  const curves = quadratics(glyph.path.commands, font.unitsPerEm)
  if (!curves.length) return null
  const axes = [0,1].map((axis) => extrema(curves.flat(),axis))
  for (const [lo,hi] of axes) {
    const valid = lo >= -32768 && hi <= 32767 && lo < hi
    if (!valid) throw new Error(`Glyph ${glyph.name} exceeds the outline encoding`)
  }
  const refs = curves.map((curve) => texels.push(...curve.map(([x,y]) => pair(x,y)))-3)
  const base = texels.length
  texels.push(pair(axes[0][0],axes[1][0]), pair(axes[0][1],axes[1][1]))
  texels.push(...Array(2*bands).fill(0))
  // Glyph's horizontal headers first (Y partitions), then vertical (X).
  for (const axis of [1,0]) {
    writeBands(base+2+(1-axis)*bands, axes[axis], curves.map((curve) => extrema(curve,axis)), refs)
  }
  return { base, axes }
}

const glyphCache = new Map()
function encodeGlyph(font,glyph) {
  const key = `${font.names.fontSubfamily.en}:${glyph.index}`
  if (!glyphCache.has(key)) glyphCache.set(key,writeGlyph(font,glyph))
  return glyphCache.get(key)
}

function characters(font,text) {
  return [...text].map((char) => {
    const glyph = font.charToGlyph(char)
    if (!glyph.index) throw new Error(`Missing glyph: ${char}`)
    return glyph
  })
}

function place(outline, pen, size) {
  const offset = Math.round(pen*64)
  if (offset < 0 || offset > 65535) throw new Error("Pen offset exceeds the placement encoding")
  const bounds = outline.axes.map((axis, dim) =>
    axis.map((coordinate) => coordinate*size/em+(dim === 0 ? offset/64 : 0)),
  )
  return { word: pair(outline.base,offset), bounds }
}

function shape(text,size,weight) {
  const font = fonts.get(weight)
  const glyphs = characters(font,text)
  const tracking = weight === 500 ? 0.25 : 0
  const placed = []
  let pen = 0
  for (let i=0; i<glyphs.length; i++) {
    const glyph = glyphs[i]
    const outline = encodeGlyph(font, glyph)
    if (outline) placed.push(place(outline,pen,size))
    const kern = i+1 < glyphs.length ? font.getKerningValue(glyph,glyphs[i+1]) : 0
    pen += (glyph.advanceWidth+kern)*size/font.unitsPerEm + tracking
  }
  return placed
}

function writeRowBins(placed,text) {
  const left = placed.map((g) => g.bounds[0][0])
  const right = placed.map((g) => g.bounds[0][1])
  if ([left,right].some((edge) => edge.some((v,i) => i > 0 && v < edge[i-1]))) {
    throw new Error(`Non-monotonic ink bounds: ${text}`)
  }
  const placements = texels.length
  texels.push(...placed.map((g) => g.word))
  const firstBin = Math.floor(left[0]/bin)
  const lastBin = Math.floor(right.at(-1)/bin)
  const binBase = texels.length
  for (let j=firstBin; j<=lastBin; j++) {
    const first = right.filter((edge) => edge < j*bin).length
    const end = left.filter((edge) => edge <= (j+1)*bin).length
    texels.push(pair(placements+first,placements+end))
  }
  return { firstBin, lastBin, binBase, rightEdge: right.at(-1) }
}

function checkSafeArea(x0,y0,x1,y1,text) {
  if (x0 < 19 || x1 > 401 || y0 < 19 || y1 > 601) {
    throw new Error(`Ink crosses card safe area: ${text}`)
  }
}

function layout([text,x,y,size,weight]) {
  const placed = shape(text,size,weight)
  const { firstBin, lastBin, binBase, rightEdge } = writeRowBins(placed,text)
  const top = Math.floor(Math.min(...placed.map((g) => g.bounds[1][0])))
  const bottom = Math.ceil(Math.max(...placed.map((g) => g.bounds[1][1])))
  checkSafeArea(x+firstBin*bin,y+top,x+rightEdge,y+bottom,text)
  return [[x,y,size,binBase],[firstBin,lastBin,top,bottom]]
}

const metrics = copy.rows.map(layout)
if (texels.length >= 65536) throw new Error("Font atlas exceeds the u16 address space")
const height = Math.ceil(texels.length/textureWidth)
const lines = []
for (let i=0; i<texels.length; i+=12) {
  lines.push(`  ${texels.slice(i,i+12).map((word) => `0x${word.toString(16)}`).join(", ")},`)
}
console.log(`// Generated by extract-type.mjs from the pinned OFL font sources in fonts/.
const words = [
${lines.join("\n")}
]

module.exports = {
  words,
  width: ${textureWidth},
  height: ${height},
  bandCount: ${bands},
  em: ${em},
  bin: ${bin},
  rows: ${JSON.stringify(metrics)},
}`)
