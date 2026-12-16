const statuses = ["running", "verifying", "preparing", "passed"]
const lanes = ["Runtime", "Model", "Tools", "Checks"]
const radarTokens = ["status-info", "avatar-purple", "status-warning", "status-success"]
const trajectoryTokens = ["status-info", "avatar-purple", "avatar-orange", "status-success"]
const spareTokens = ["avatar-cyan", "avatar-blue", "avatar-pink", "avatar-yellow"]
const luminanceWeights = [0.2126, 0.7152, 0.0722]

function rgba(hex) {
  return [1, 3, 5, 7].map((i) => parseInt(hex.slice(i, i + 2), 16))
}

function mix(from, to, weight) {
  return from.map((value, i) => Math.round(value + (to[i] - value) * weight))
}

function luminance(rgb) {
  return rgb.reduce((sum, byte, i) => {
    const s = byte / 255
    const linear = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    return sum + luminanceWeights[i] * linear
  }, 0)
}

function contrast(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function legible(color, bg, text) {
  const ground = luminance(bg)
  if (contrast(luminance(color), ground) >= 3) return color
  // Preserve as much of the theme pigment as possible. The same adjusted
  // ink is used for the shader and its native keys.
  const black = [0, 0, 0]
  const white = [255, 255, 255]
  const neutral = contrast(ground, 0) > contrast(ground, 1) ? black : white
  const target = contrast(luminance(text), ground) >= 3 ? text : neutral
  let low = 0
  let high = 1
  for (let i = 0; i < 10; i++) {
    const mid = (low + high) / 2
    if (contrast(luminance(mix(color, target, mid)), ground) >= 3) high = mid
    else low = mid
  }
  return mix(color, target, high)
}

const packed = ([r, g, b]) => r * 65536 + g * 256 + b
const hex = (rgb24) => `#${rgb24.toString(16).padStart(6, "0")}`

function categoryInks(tokens, ink) {
  const colors = tokens.map(ink)
  const used = colors.slice()
  // Contrast adjustment can leave nominally different colors only a few
  // RGB steps apart. Keep the later semantic color and find a visible spare.
  const close = (a, b) => a.every((byte, i) => Math.abs(byte - b[i]) <= 4)
  return colors.map((color, i) => {
    if (!colors.slice(i + 1).some((other) => close(color, other))) return color
    for (const token of spareTokens) {
      const spare = ink(token)
      if (used.some((other) => close(spare, other))) continue
      used.push(spare)
      return spare
    }
    return color
  })
}

function palette(theme, radar) {
  const resolve = (token) => rgba(theme.Resolve(token))
  // The native shader wrapper paints an opaque field. For translucent
  // bg-base tokens use their RGB as opaque; the List keeps native compositing.
  const bg = resolve("bg-base").slice(0, 3)
  const flat = (token) => {
    const color = resolve(token)
    return mix(bg, color, color[3] / 255)
  }
  const text = flat("text-chrome")
  const ink = (token) => legible(flat(token), bg, text)
  const inks = categoryInks(radar ? radarTokens : trajectoryTokens, ink).map(packed)
  // 1 controls + up to 60 points + 3 palette slots. A numeric f32 can
  // represent every RGB24 exactly; unlike a bitcast it never carries NaNs.
  const values = [
    ...bg.map((byte) => byte / 255),
    packed(flat("surface-1")),
    packed(flat("border-weak")),
    packed(flat("border-base")),
    packed(text),
    packed(ink("accent")),
    ...inks,
  ]
  return { binding: { name: "inks", type: "vec4f", count: 3, values }, swatches: inks.map(hex) }
}

module.exports = { statuses, lanes, palette }
