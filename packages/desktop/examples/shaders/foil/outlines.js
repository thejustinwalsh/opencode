// Hand-drawn quadratic paths in the illustration's 420 × 310 coordinate space.
// Each contour starts with a point; segments are line endpoints or quadratic
// control/end pairs. Contours close implicitly. No SVG/texture source.
const paths = {
  farTide: [
    [20, 243],
    [52, 191, 133, 202],
    [190, 210, 233, 172],
    [314, 105, 398, 153],
    [329, 139, 263, 205],
    [205, 258, 130, 237],
    [55, 219, 20, 270],
  ],
  whale: [
    [106, 195],
    [79, 187, 61, 147],
    [44, 155, 48, 181],
    [51, 207, 87, 222],
    [66, 219, 42, 240],
    [22, 261, 38, 279],
    [59, 256, 97, 249],
    [135, 242, 145, 210],
    [198, 214, 244, 189],
    [249, 219, 290, 245],
    [310, 256, 322, 249],
    [290, 216, 296, 177],
    [341, 162, 365, 138],
    [389, 115, 386, 89],
    [387, 62, 356, 54],
    [321, 42, 279, 64],
    [231, 80, 190, 134],
    [157, 170, 137, 175],
    [128, 165, 109, 164],
    [119, 175, 116, 185],
  ],
  back: [
    [101, 211],
    [144, 186, 185, 152],
    [229, 96, 281, 74],
    [334, 49, 362, 66],
    [387, 71, 382, 93],
    [369, 85, 345, 91],
    [294, 88, 250, 116],
    [202, 144, 169, 175],
    [137, 203, 101, 211],
  ],
  belly: [
    [144, 205],
    [218, 195, 265, 151],
    [316, 156, 374, 114],
    [353, 155, 287, 174],
    [211, 218, 144, 205],
  ],
  fin: [
    [252, 158],
    [270, 147, 294, 155],
    [282, 208, 313, 244],
    [268, 227, 252, 188],
    [244, 169, 252, 158],
  ],
  tail: [
    [109, 213],
    [71, 205, 59, 163],
    [58, 193, 86, 218],
    [91, 225, 109, 213],
  ],
  crest: [
    [121, 229],
    [171, 219, 227, 254],
    [276, 285, 332, 228],
    [363, 200, 398, 199],
    [357, 221, 340, 247],
    [293, 303, 232, 276],
    [169, 239, 121, 244],
    [79, 246, 35, 285],
    [69, 244, 121, 229],
  ],
  spray: [
    [189, 262],
    [227, 266, 254, 285],
    [283, 299, 315, 276],
    [292, 306, 255, 297],
    [226, 279, 189, 262],
  ],
  // Centered local stamps translated and scaled in the shader.
  star: [
    [20, 0],
    [22, 18, 36, 20],
    [22, 22, 20, 40],
    [18, 22, 4, 20],
    [18, 18, 20, 0],
  ],
  seal: [
    [20, 0],
    [38, 10, 40, 20],
    [38, 30, 20, 40],
    [2, 30, 0, 20],
    [2, 10, 20, 0],
  ],
  plate: [
    [1.5,0], [38.5,0], [40,0,40,1.0], [40,39],
    [40,40,38.5,40], [1.5,40], [0,40,0,39], [0,1], [0,0,1.5,0],
  ],
  oval: [
    [20,0], [28,0,34,6], [40,12,40,20], [40,28,34,34],
    [28,40,20,40], [12,40,6,34], [0,28,0,20], [0,12,6,6], [12,0,20,0],
  ],
  bar: [[0,0], [40,0], [40,40], [0,40]],
}

function geometry() {
  const points = []
  const bounds = []
  const ranges = []
  const names = []
  for (const [name, [first, ...segments]] of Object.entries(paths)) {
    const start = points.length / 2
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    function put([x, y]) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
      points.push(`${2*x+65536*2*y}u`)
    }
    let from = first
    put(first)
    for (const s of [...segments, first]) {
      const end = s.slice(-2)
      if (s.length === 2 && from[0] === end[0] && from[1] === end[1]) continue
      put(s.length === 4 ? s.slice(0, 2) : [(from[0]+end[0])/2, (from[1]+end[1])/2])
      put(end)
      from = end
    }
    // Pad so each band's first start point is aligned to an even word.
    points.push("0u")
    names.push(`const ${name} = ${bounds.length}u;`)
    ranges.push(`${(points.length/2-1-start)*65536+start}u`)
    bounds.push(`vec4f(${minX},${minY},${maxX},${maxY})`)
  }
  return `${names.join("\n")}
const pathBounds = array(${bounds.join(",")});
const pathHeaders = array(${ranges.join(",")});
const pathPoints = array(${points.join(",")});
`
}

module.exports = geometry()
