const { statuses } = require("./palette")

const scenes = [
  { value: "project", label: "Project snapshot" },
  { value: "relay", label: "Demo · Relay" },
  { value: "prism", label: "Demo · Prism" },
  { value: "eclipse", label: "Demo · Eclipse" },
]

function demo(radar, scene) {
  const prism = scene === "prism"
  if (radar) {
    const names = [
      "Optics",
      "Atlas",
      "Glyphs",
      "Index",
      "Proof",
      "Orbit",
      "Shell",
      "Archive",
      "Fold",
      "Vector",
      "Signal",
      "Bridge",
    ]
    return {
      points: (prism ? [29, 4, 14, 18, 8, 42, 3, 23, 12, 33, 9, 17] : [3, 56, 19, 8, 33]).map(
        (calls, i) => ({
          name: names[i],
          calls,
          status: i % 4 === 1 ? "verifying" : i % 4 === 2 ? "preparing" : "running",
        }),
      ),
    }
  }
  const beats = prism
    ? [
        [0, 3, 18, 40, 65, 82, 96, 100],
        [5, 10, 14, 23, 31, 35, 44, 52, 59, 68, 71, 76, 86, 91],
        [8, 12, 13, 25, 29, 32, 34, 48, 50, 56, 69, 72, 73, 74, 77, 88, 93],
        [19, 37, 60, 79, 94],
      ]
    : [
        [0, 7, 62, 78, 98],
        [4, 19, 20, 21, 23, 49, 63, 71, 79],
        [12, 14, 33, 34, 35, 38, 40, 42, 64, 67],
        [51, 83, 89],
      ]
  const points = []
  beats.forEach((times, lane) =>
    times.forEach((t, i) => {
      const duration = [0, 3, 1, 5][lane]
      points.push({
        lane,
        at: t * 1000,
        end: (t + duration) * 1000,
        name: ["Transition", "Model step", ["Read", "Search", "Patch"][i % 3], "Check"][lane],
        status: lane === 3 ? "passed" : "completed",
      })
    }),
  )
  return { points: points.sort((a, b) => a.at - b.at) }
}

function geometry(points, radar) {
  const data = []
  const start = radar ? 0 : points[0].at
  const span = radar ? 0 : Math.max(...points.map((p) => p.end)) - start
  points.forEach((p, i) => {
    if (radar) {
      const angle = (i / points.length - 0.17) * Math.PI * 2
      const radius = [0.87, 0.62, 0.94, 0.74, 0.53][i % 5]
      data.push(
        radius * Math.cos(angle),
        radius * Math.sin(angle),
        Math.min(1, p.calls / 36),
        Math.max(0, statuses.indexOf(p.status)),
      )
    } else {
      data.push(span ? (p.at - start) / span : 0.5, p.lane, span ? (p.end - start) / span : 0.5, 0)
    }
  })
  while (data.length < 48 * 4) data.push(0)
  return { binding: { name: "points", type: "vec4f", count: 48, values: data }, start }
}

function plot(result, radar, index, animated) {
  // A refresh or scene change produces a new result. Selection and motion
  // changes keep the same points binding, including its values array.
  if (!result.geometry) result.geometry = geometry(result.points, radar)
  const { binding, start } = result.geometry
  const values = [result.points.length, index + 1, animated ? 1 : 0, result.offset || 0]
  const controls = { name: "controls", type: "vec4f", count: 1, values }
  return { bindings: [controls, binding], start }
}

module.exports = { scenes, demo, plot }
