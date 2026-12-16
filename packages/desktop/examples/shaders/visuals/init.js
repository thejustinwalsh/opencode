const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const snapshot = require("./snapshot")
const { scenes, demo, plot } = require("./scenes")
const light = require("./light")
const playback = require("./relay")
const { statuses, lanes, palette } = require("./palette")

const foreground = "text-chrome"
const muted = "text-muted"
const row = Object.freeze({ w: "full", gap: 8, align: "center" })
const space = () => ui.spacer({ grow: 1 })
const caption = (text, color = muted) =>
  ui.text(text, { mono: true, size: 11, tracking: 0.5, color })
const seconds = (ms) => `${(ms / 1000).toFixed(2)}s`
const button = (text, onPress, disabled = false) =>
  ui.button({ text, onPress, disabled, size: "small" })

function swatch(color) {
  return ui.box({ w: 8, h: 8, fill: color, radius: 4 })
}

function values(points, radar, start, height, colors) {
  return ui.col(
    { w: "full", h: height, px: 18, gap: 8, scrollY: true },
    points.map((point, i) =>
      ui.row(row, [
        caption(radar ? `${i + 1}` : seconds(point.at - start)),
        swatch(colors[radar ? Math.max(0, statuses.indexOf(point.status)) : point.lane]),
        ...(!radar ? [caption(lanes[point.lane])] : []),
        ui.text(point.name, {
          mono: true,
          size: 11,
          color: foreground,
          truncate: true,
          grow: 1,
          shrink: true,
        }),
        caption(radar ? `${point.calls} calls  /  ${point.status}` : point.status),
      ]),
    ),
  )
}

function summary(result, radar, start, colors) {
  const labels = radar ? statuses.slice(0, result.phase ? 4 : 3) : lanes
  const counts = labels.map(() => 0)
  for (const point of result.points) {
    const group = radar ? labels.indexOf(point.status) : point.lane
    if (group >= 0 && group < counts.length) counts[group]++
  }
  const groups = labels.map((label, i) =>
    ui.row({ gap: 5, align: "center" }, [
      swatch(colors[i]),
      caption(`${label} ${counts[i]}`, foreground),
    ]),
  )
  if (!radar) {
    const last = result.points[result.points.length - 1]
    groups.push(caption(`Latest start +${seconds(last.at - start)}`))
  }
  return ui.row({ ...row, gap: 14, px: 18, py: 8, wrap: true }, groups)
}

function chart(id, props, state, animate, height, themePalette) {
  const radar = id === "radar"
  const points = state.result.points
  const p = points[state.index]
  const { bindings, start } = plot(state.result, radar, state.index, animate)
  bindings.push(themePalette.binding)
  const colors = themePalette.swatches
  const fallback = values(points, radar, start, height, colors)
  let surface = fallback
  if (!state.list && typeof ui.surface === "function") {
    const shader = {
      source: state.result.phase ? light.relay[id] : light[id],
      bindings,
      animated: animate,
    }
    const label = radar ? "Radar attempts" : "Trajectory events"
    surface = ui.surface({ w: props.width, h: height, label, shader }, fallback)
  }
  const interval = !radar && p.end > p.at ? ` – ${seconds(p.end - start)}` : ""
  const detail = radar
    ? `${p.status}  /  ${p.calls} tool calls`
    : `${lanes[p.lane]}  /  +${seconds(p.at - start)}${interval}  /  ${p.status}`
  return [
    surface,
    summary(state.result, radar, start, colors),
    ui.col({ w: "full", px: 18, py: 12, gap: 6, fill: "surface-1" }, [
      ui.row(row, [
        caption(`${state.index + 1} / ${points.length}`, foreground),
        ui.text(p.name, {
          color: foreground,
          weight: "medium",
          size: 15,
          grow: 1,
          truncate: true,
          shrink: true,
        }),
        button("Prev", () => state.move(-1)),
        button("Next", () => state.move(1)),
      ]),
      caption(detail),
    ]),
  ]
}

function panel(ctx, id, title) {
  const radar = id === "radar"
  const layout = ctx.GetService("Layout")
  const server = ctx.GetService("Server")
  const servers = ctx.GetService("Servers")
  const changed = ctx.CreateSignal()
  const system = ctx.GetService("System")
  const epoch = system.Now()
  const sessions = ctx.GetService("Sessions")
  const theme = ctx.GetService("Theme")
  let themePalette = palette(theme, radar)
  theme.Changed.Connect(() => {
    themePalette = palette(theme, radar)
    changed.Fire()
  })
  let current
  let source = "project"
  let paused = false
  let list = false

  const stopRun = () => current?.run?.stop()
  ctx.Disposing.Connect(stopRun)
  sessions.RoutedChanged.Connect(() => {
    if (!current?.run) return
    stopRun()
    changed.Fire()
  })

  function reset(scene) {
    stopRun()
    paused = false
    source = scene
    current = null
    changed.Fire()
  }
  function open(demoMode) {
    list = false
    reset(demoMode ? "relay" : "project")
    layout.OpenPanel(id)
  }
  function loader(state, props, host) {
    return async function load(task) {
      if (state.loading || state !== current) return
      state.loading = true
      state.error = null
      changed.Fire()
      try {
        const options = { directory: props.directory, timeout: 12 }
        if (host) options.server = host
        const ownsRead = () => state === current
        const result = await snapshot(server, options, props.sessionId, radar, task, ownsRead)
        if (!ownsRead()) return
        state.result = result
        state.index = 0
      } catch {
        state.result = null
        state.error = "Cannot read LAZERS. Check the server plugin and session permissions."
      } finally {
        state.loading = false
        if (state === current) changed.Fire()
      }
    }
  }
  function toolbar(view, state, load) {
    const result = state.result
    const controls = [
      ui.select({
        label: "Source",
        value: source,
        options: scenes,
        onChange: (e) => reset(e.value),
      }),
      space(),
    ]
    if (source === "project")
      controls.push(
        button(result ? "Refresh" : "Read", () => load(result && result.task), !!state.loading),
      )
    if (state.run && !view.reducedMotion) controls.push(button("Replay", () => reset("relay")))
    if (typeof ui.surface === "function") {
      controls.push(
        button(list ? "Plot" : "List", () => {
          list = !list
          changed.Fire()
        }),
      )
    }
    if (!view.reducedMotion && !list && (state.run || typeof ui.surface === "function"))
      controls.push(
        button(
          paused ? "Play" : "Pause",
          () => {
            paused = !paused
            if (!paused) state.inspect = false
            changed.Fire()
          },
          !!state.run && !result.playing && !paused,
        ),
      )
    return ui.row(
      { w: "full", px: 12, py: 10, gap: 6, wrap: true, align: "center", fill: "bg-base" },
      controls,
    )
  }
  function heading(result, narrow) {
    const synthetic = source !== "project"
    const unit = radar ? "ATTEMPTS" : "EVENTS"
    return ui.col({ w: "full", px: 18, pt: 18, pb: 8, gap: 6 }, [
      caption(
        synthetic
          ? `LAZERS   /   SYNTHETIC DEMO   ·   ${source.toUpperCase()}`
          : "LAZERS   /   PROJECT SNAPSHOT",
        foreground,
      ),
      ui.row(row, [
        ui.text(title, {
          size: narrow ? 24 : 32,
          tracking: -0.8,
          weight: "semibold",
          color: foreground,
        }),
        space(),
        ...(result && result.phase && !narrow
          ? [caption(result.phase, foreground), caption(`${result.passed} / 12 PASSED    ·`)]
          : []),
        caption(result ? `${result.points.length} ${unit}` : "—"),
      ]),
    ])
  }
  function notice(state) {
    const empty = radar ? "No active attempts." : "No timed events in this window."
    const message = state.loading
      ? "Reading snapshot…"
      : state.error ||
        (state.result ? empty : "Choose Read for this project, or select a synthetic demo above.")
    return ui.text(message, { pad: 18, color: muted, wrap: true })
  }
  function sceneState(props, host) {
    const key =
      source === "project" ? JSON.stringify([host, props.directory, props.sessionId]) : source
    if (!current || current.key !== key) {
      current = { key, index: 0 }
      if (source === "relay") {
        // The host renders the selected tab, not the tab it just hid.
        const visible = () => !layout.Narrow() && layout.PanelState(id) === "visible"
        current.run = playback(system, epoch, radar, changed, visible)
      } else if (source !== "project") current.result = demo(radar, source)
    }
    return current
  }
  function advance(state, view, active) {
    const animate = !view.reducedMotion && !paused && active && !list
    if (!state.run) return animate
    state.result = state.run.sample(animate, view.reducedMotion)
    if (!state.inspect) state.index = state.result.focus
    return state.result.playing
  }
  function render(view, props) {
    const host = source === "project" ? servers.Current() : null
    const state = sceneState(props, host)
    const animate = advance(state, view, props.active)
    const result = state.result
    const points = result ? result.points : []
    const load = loader(state, props, host)
    const body = [toolbar(view, state, load), heading(result, props.width < 480)]
    const hasTasks = result?.tasks?.length
    if (hasTasks)
      body.push(
        ui.row({ px: 18, py: 5 }, [
          ui.select({
            label: "Task",
            options: result.tasks,
            value: result.task,
            disabled: !!state.loading,
            onChange: (e) => load(e.value),
          }),
        ]),
      )
    if (points.length) {
      const height = Math.max(260, Math.floor(props.height - (hasTasks ? 300 : 254)))
      const move = (delta) => {
        if (state.run) {
          state.inspect = true
          paused = true
        }
        state.index = (state.index + delta + points.length) % points.length
        changed.Fire()
      }
      body.push(
        ...chart(id, props, { index: state.index, result, move, list }, animate, height, themePalette),
      )
    } else {
      body.push(notice(state))
    }
    return ui.col({ w: "full", h: "full", fill: "bg-base", scrollY: true }, body)
  }
  ctx.AddPanel({
    id,
    title: `LAZERS · ${title}`,
    wide: true,
    width: 920,
    render,
    onClose: () => reset(source),
  })
  ctx.AddCommand({ id, title: `LAZERS: ${title}`, requiresSession: true, run: () => open(false) })
  ctx.AddCommand({
    id: `${id}-demo`,
    title: `LAZERS: ${title} · Synthetic demo`,
    requiresSession: true,
    run: () => open(true),
  })
}

module.exports = plugin.defineWindow((ctx) => {
  panel(ctx, "radar", "Radar")
  panel(ctx, "trajectory", "Trajectory")
})
