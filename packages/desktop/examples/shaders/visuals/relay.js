// One score, in 200 ms beats. Both instruments open four seconds into the run.
const first = 20
const last = 80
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
const events = []
const stations = []
const launches = [0, 2, 5, 9, 13, 17, 24, 26, 28, 37, 39, 41]
const checks = [32, 44, 51, 54, 56, 59, 61, 64, 66, 69, 71, 74]
launches.forEach((born, i) => {
  const angle = ([0, 6, 2, 8, 4, 10, 1, 5, 9, 3, 7, 11][i] / 12 - 0.17) * Math.PI * 2
  const radius = [0.89, 0.82, 0.74, 0.91, 0.85, 0.72, 0.56, 0.63, 0.53, 0.96, 0.6, 0.93][i]
  const verify = checks[i]
  stations.push(radius * Math.cos(angle), radius * Math.sin(angle), born, verify)
  function emit(lane, beat, duration, action) {
    events.push({
      lane,
      beat,
      worker: i,
      at: beat * 200,
      end: (beat + duration) * 200,
      name: `${names[i]}  /  ${action}`,
    })
  }
  emit(0, born, 0, "Dispatch")
  emit(1, born + 4, 6, "Model step")
  emit(2, born + 10, 2, "Read")
  emit(2, verify - 6, 3, "Patch")
  emit(3, verify, 5, "Verify")
})
events.sort((a, b) => a.at - b.at)

function geometry(values) {
  return { name: "points", type: "vec4f", count: values.length / 4, values }
}
const constellation = geometry(stations)
const trace = geometry(events.flatMap((e) => [e.beat / last, e.lane, e.end / 16000, e.beat]))

function worker(i, beat) {
  const age = beat - launches[i]
  const check = beat - checks[i]
  return {
    name: names[i],
    calls: Number(age >= 10) + Number(check >= -6),
    status: check >= 5 ? "passed" : check >= 0 ? "verifying" : age >= 4 ? "running" : "preparing",
  }
}

function frame(radar, beat) {
  const seen = events.filter((e) => e.beat <= beat)
  const workers = launches.filter((t) => t <= beat).map((_, i) => worker(i, beat))
  const points = radar
    ? workers
    : seen.map((e) => ({
        ...e,
        status: e.end > beat * 200 ? "running" : e.lane === 3 ? "passed" : "completed",
      }))
  const passed = workers.filter((p) => p.status === "passed").length
  const phase = beat >= 79 ? "VERIFIED" : beat >= 51 ? "VERIFY" : beat >= 37 ? "EXECUTE" : "FAN OUT"
  return {
    points,
    phase,
    passed,
    focus: radar ? seen[seen.length - 1].worker : seen.length - 1,
    geometry: { binding: radar ? constellation : trace, start: 0 },
  }
}

// Wake only at starts and completions. The window clock supplies sub-beat motion.
const deadlines = [...new Set(events.flatMap((e) => [e.beat, e.end / 200]).concat(last))].sort(
  (a, b) => a - b,
)

function playback(system, epoch, radar, changed, visible) {
  let beat = first
  let origin
  let timer
  function stop() {
    if (timer != null) clearTimeout(timer)
    timer = null
    if (origin != null) beat = Math.min(last, (system.Now() - origin) / 200)
    origin = null
  }
  function schedule() {
    if (timer != null) return
    if (origin == null) origin = system.Now() - beat * 200
    const next = deadlines.find((t) => t > beat)
    timer = setTimeout(
      () => {
        timer = null
        if (visible()) beat = Math.min(last, (system.Now() - origin) / 200)
        else origin = null // Keep the last presented event, not a hidden one.
        changed.Fire()
      },
      Math.max(1, origin + next * 200 - system.Now()),
    )
  }
  function sample(active, reduced) {
    if (active && !reduced && beat < last) schedule()
    else stop()
    if (reduced) beat = last
    const result = frame(radar, beat)
    result.playing = origin != null
    result.offset = result.playing ? (epoch - origin) / 1000 : beat / 5
    return result
  }
  return { sample, stop }
}

module.exports = playback
