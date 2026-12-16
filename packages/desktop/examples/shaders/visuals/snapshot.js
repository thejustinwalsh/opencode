// Small projection of src/streams/frame.ts using Psychoscript's byte codecs.
// Text slots below are identifiers/enums, never the objective, transcript or tool arguments.
const decoder = new TextDecoder()

function rows(data, limit, project) {
  if (typeof data !== "string" || data.length > 4194304) throw Error("Invalid frame")
  const bytes = Uint8Array.fromBase64(data)
  const frame = new DataView(bytes.buffer)
  const word = (i) => frame.getUint32(i, true)
  const count = word(0)
  const end = word(4)
  const first = Math.ceil((32 + 4 * count) / 8) * 8
  if (count > limit || end !== bytes.length || first > end) throw Error("Invalid window")
  const result = []
  let base = count ? word(32) : end
  if (base !== first) throw Error("Invalid row offset")
  for (let i = 0; i < count; i++) {
    const next = i + 1 === count ? end : word(32 + (i + 1) * 4)
    if (next <= base || next > end || next % 8) throw Error("Invalid row offset")
    const row = new DataView(bytes.buffer, base, next - base)
    function field(column, type) {
      if (row.getUint8(column >> 3) & (1 << (column % 8))) return null
      const slot = 8 + column * 8
      if (type === "count")
        return row.getInt32(slot + 4, true) * 4294967296 + row.getUint32(slot, true)
      if (type === "time") {
        const time = row.getFloat64(slot, true)
        return Number.isFinite(time) ? time : null
      }
      const start = base + row.getUint32(slot, true)
      const finish = start + row.getUint32(slot + 4, true)
      if (start < base + slot + 8 || finish > next) throw Error("Invalid text offset")
      let stop = Math.min(finish, start + 80)
      while (stop > start && stop < finish && (bytes[stop] & 0xc0) === 0x80) stop--
      return decoder.decode(bytes.subarray(start, stop))
    }
    result.push(project(field))
    base = next
  }
  return result
}

let serial = 0
async function read(server, options, scope, source, window, project, taskID) {
  const stream = `visuals-${Date.now()}-${++serial}-${Math.random()}`
  const input = {
    stream,
    source,
    window,
    filter: taskID ? { scope, taskID } : { scope, state: "all" },
    order: taskID ? "timeline" : "recent",
    anchor: taskID ? "tail" : "head",
  }
  if (source === "radar.assignments") input.filter = { scope }
  try {
    const response = await server.RpcAsync("lazers.streams", "open", input, options)
    if (!response.ok) throw Error(`Stream unavailable (${response.status})`)
    return rows(response.json?.output?.data, window, project)
  } finally {
    // A lost response can leave a stream open.
    try {
      await server.RpcAsync("lazers.streams", "close", { stream }, options)
    } catch {
      // The server expires abandoned streams; preserve the original read outcome.
    }
  }
}

function event(f) {
  const kind = f(3)
  const lane =
    kind === "tool"
      ? 2
      : kind === "check"
        ? 3
        : kind === "assistant-step" || kind === "assistant-error" || kind === "provider-retry"
          ? 1
          : 0
  const at = f(21, "time") ?? f(4, "time")
  const end = f(22, "time") ?? f(20, "time") ?? at
  return { lane, at, end, name: f(14) || f(10) || kind, status: f(13) || f(12) || kind }
}

module.exports = async function snapshot(server, options, sessionID, radar, selected, ownsRead) {
  const scope = { kind: "project", sessionID }
  if (radar) {
    const points = await read(server, options, scope, "radar.assignments", 12, (f) => ({
      name: f(11) || f(4).slice(0, 8),
      status: f(6),
      calls: f(8, "count"),
    }))
    return { points }
  }
  const tasks = await read(server, options, scope, "tasks.schedule", 16, (f) => ({
    value: f(0),
    label: f(4) || f(0).slice(0, 8),
  }))
  if (!ownsRead()) return null
  if (!tasks.length) return { tasks, points: [] }
  const task = tasks.find((t) => t.value === selected) || tasks[0]
  const events = await read(server, options, scope, "trajectory.events", 48, event, task.value)
  return {
    tasks,
    task: task.value,
    points: events.filter((e) => e.at !== null).sort((a, b) => a.at - b.at),
  }
}
