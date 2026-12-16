const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const source = require("./foil")
const { bindType } = require("./type")
const { rows, power } = require("./copy")
const { createSummon } = require("./summon")
const { STAGE_W, STAGE_H, driveMotion, hitsSeal } = require("./motion")

const ID = "specimen"
const PANE_WIDTH = 552
const binding = (name, values) => ({ name, type: "vec4f", count: values.length / 4, values })

function swatches(theme) {
  const read = (token, fallback) => {
    const raw = theme.Resolve(token)
    const hex = /^#[\da-f]{8}$/i.test(raw) ? raw : fallback
    return [1,3,5,7].map((i) => parseInt(hex.slice(i, i + 2), 16)/255)
  }
  const bg = read("bg-base", "#15151aff")
  const opaque = (token) => {
    const rgba = read(token, "#00000000")
    return [
      ...bg.slice(0, 3).map((c,i) => c*(1-rgba[3])+rgba[i]*rgba[3]),
      1,
    ]
  }
  return binding("palette", [
    ...opaque("surface-1"), ...opaque("border-base"),
    ...opaque("text-base"), ...opaque("text-muted"), ...bg,
  ])
}

function stillLabel(w, h) {
  return ui.col({
    w, h, fill: "surface-1", align: "center", justify: "center", gap: 10,
  }, [
    ui.text(rows[0][0], { mono: true, size: 11, color: "text-muted" }),
    ui.text(rows[1][0], { size: 36, weight: "bold" }),
    ui.text(rows[2][0], { mono: true, size: 11, color: "text-muted" }),
    ui.text(rows[3][0], { mono: true, size: 11, color: "text-muted" }),
    ui.text(rows[4][0], { size: 22, weight: "bold" }),
    ui.text(power, { w: w*0.8, wrap: true, textAlign: "center" }),
    ui.text(`${rows[7][0]} · ${rows[8][0]}`, { mono: true, size: 11, color: "text-muted" }),
  ])
}

function statusBody(state) {
  const model = state?.model
  return [
    model && `${model.providerID}/${model.id}`,
    state?.detail,
  ].filter(Boolean).join("\n\n")
}

function controlAction(status, seen) {
  if (status.cancellable) return "cancel"
  if (status.busy || !status.available) return status.state ? "inspect" : "blocked"
  if (status.state && status.state !== seen) return "inspect"
  return "spawn"
}

function statusHelp(status) {
  if (status.state) return statusBody(status.state)
  if (status.blocked) return "The previous call’s stop could not be confirmed."
  if (!status.available) return "A writable project session is required."
}

function spawnControl(live, status, seen) {
  const button = { key: "spawn", text: "Spawn", size: "small" }
  if (!live) return button
  const action = controlAction(status,seen)
  return {
    ...button,
    text: action === "spawn" ? button.text : (status.state?.status ?? button.text),
    help: statusHelp(status),
    disabled: action === "blocked",
  }
}

module.exports = plugin.defineWindow((ctx) => {
  const layout = ctx.GetService("Layout")
  const theme = ctx.GetService("Theme")
  const system = ctx.GetService("System")
  const dialog = ctx.GetService("Dialog")
  const sessions = ctx.GetService("Sessions")
  const changed = ctx.CreateSignal()
  const frames = ctx.CreateSignal()
  const motion = driveMotion(() => system.Now(), () => layout.PanelState(ID) === "visible", frames)
  // The image belongs to this window plugin instance. Render refreshes only
  // replace controls or theme values; they never create or update font bytes.
  let typeBinding
  let palette
  let sealPressed = false
  let seen
  theme.Changed.Connect(() => {
    palette = undefined
    changed.Fire()
  })

  function illuminate(on) {
    motion.summon(on)
    changed.Fire()
  }
  const call = createSummon(ctx, changed, () => illuminate(true))
  function summon() {
    if (call.live()) return call.start()
    // The same Spawn/Seal action can replay the local physical reveal.
    illuminate(true)
  }
  async function inFlight(state) {
    const stop = await dialog.ConfirmAsync({
      title: state?.status ?? "DeepSeek call",
      body: statusBody(state),
      confirmLabel: "Cancel call",
      cancelLabel: "Keep waiting",
      destructive: true,
    })
    if (stop && call.view().cancellable) call.cancel()
  }
  async function inspect(state) {
    await dialog.AlertAsync({ title: state.status, body: statusBody(state) })
    seen = state
    changed.Fire()
  }
  function pressSpawn() {
    if (!call.live()) return summon()
    const status = call.view()
    switch (controlAction(status,seen)) {
      case "spawn": return summon()
      case "cancel": return inFlight(status.state)
      case "inspect": return inspect(status.state)
    }
  }
  function move(e) {
    if (!e.inside || !Number.isFinite(e.nx) || !Number.isFinite(e.ny)) return motion.aim(0,0)
    const axis = (n) => Math.max(-1,Math.min(1,2*n-1))
    motion.aim(axis(e.nx),axis(e.ny))
  }
  function cardShader(pose) {
    if (typeBinding === undefined) typeBinding = bindType(ctx.GetService("Images"))
    if (typeBinding === null) return undefined
    if (!palette) palette = swatches(theme)
    return {
      source, animated: pose[5] > 0,
      bindings: [binding("controls", pose), palette, typeBinding],
    }
  }
  function cardSurface(w, h, reducedMotion, fallback) {
    if (typeof ui.surface !== "function") return fallback
    const pose = motion.pose()
    const label = `DeepSeek · MR DEEPSEEKS · 500/500 · 500 DeepSeeks. ${power}`
    return ui.col({ w, h }, [ui.surface({
      key: "foil", label: reducedMotion ? label : `${label} Press P to pause or resume the foil.`,
      w, h, shader: cardShader(pose),
      onPointerMove: move,
      onPointerDown: (e) => { sealPressed = hitsSeal(e,pose) },
      onPointerUp: (e) => {
        const activate = sealPressed && hitsSeal(e,pose)
        sealPressed = false
        if (activate) return pressSpawn()
      },
      onKeyDown: (e) => { if (e.key === "p" && ![e.alt,e.ctrl,e.meta].some(Boolean)) motion.toggle() },
    }, fallback)])
  }

  function render(view, props) {
    motion.configure(props.active,view.reducedMotion)
    const controlsHeight = 32
    const scale = Math.min(Math.max(1,props.width-8)/STAGE_W,
      Math.max(1,props.height-controlsHeight)/STAGE_H)
    const w = STAGE_W*scale
    const h = STAGE_H*scale
    const top = Math.max(0,(props.height-h-controlsHeight)/2)
    const live = call.live()
    const status = call.view()
    const version = `${changed.Version()}:${live}:${status.available}:${status.blocked}:${status.busy}:${status.cancellable}`
    const chrome = view.Memo("spawn", version, () =>
      ui.button({ ...spawnControl(live,status,seen), onPress: pressSpawn }))
    const fallback = view.Memo("still", `${w}:${h}`, () => stillLabel(w,h))
    const visual = view.Memo("card", `${w}:${h}:${props.active}:${view.reducedMotion}:${changed.Version()}:${frames.Version()}`,
      () => cardSurface(w,h,view.reducedMotion,fallback))
    return ui.col({ w: "full", h: "full", fill: "bg-base", align: "center", pt: top, gap: 4 }, [
      visual,
      chrome,
    ])
  }
  ctx.AddPanel({
    id: ID, title: "DeepSeek · Foil", width: PANE_WIDTH, transient: true, render,
    onClose: () => {
      call.close()
      motion.clear()
      sealPressed = false
      seen = undefined
      changed.Fire()
    },
  })
  const routeKey = () => {
    const { serverId, id, directory, projectId } = sessions.Routed() ?? {}
    return JSON.stringify([serverId,id,directory,projectId])
  }
  let route = routeKey()
  sessions.RoutedChanged.Connect(() => {
    const next = routeKey()
    if (next === route) return
    route = next
    sealPressed = false
    seen = undefined
    illuminate(false)
  })
  ctx.AddCommand({
    id: "open", title: "DeepSeek: Open foil card", description: "Pelagic Archive · MR DEEPSEEKS",
    requiresSession: true, run: () => layout.OpenPanel(ID),
  })
})
