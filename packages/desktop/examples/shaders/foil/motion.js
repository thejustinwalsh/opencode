const STAGE_W = 496
const STAGE_H = 696
const FOCAL = 2300
const SEAL_X = 153
const SEAL_Y = -228
const REST_EPS = 0.00005
// Absolute offsets from the trigger, not frame counts. Reaching a boundary
// changes acceleration only; the spring carries position and velocity through.
const beats = [[0, 1], [0.40, 0]]
const imperceptible = (x, speed) => Math.abs(x) < REST_EPS && Math.abs(speed) < REST_EPS

function spring(decay, frequency, value = 0) {
  let target = value
  let speed = 0
  const sine = frequency ? (dt) => Math.sin(frequency*dt)/frequency : (dt) => dt
  const atRest = () => value === target && speed === 0
  return {
    get value() { return value },
    aim(next) { target = next },
    rest: atRest,
    step(dt) {
      if (!dt || atRest()) return
      const x = value - target
      const b = speed + decay*x
      const envelope = Math.exp(-decay*dt)
      const c = Math.cos(frequency*dt)
      const s = sine(dt)
      const offset = envelope*(x*c+b*s)
      speed = envelope*(speed*c-(decay*b+frequency*frequency*x)*s)
      value = target + offset
      if (imperceptible(offset,speed)) {
        value = target
        speed = 0
      }
    },
  }
}

function revealSpring() {
  // Critical damping acts as a two-pole low-pass filter without ringing.
  const flick = spring(7, 0)
  let age = 0
  let next = beats.length
  return {
    get value() { return flick.value },
    start() {
      age = 0
      next = 1
      flick.aim(beats[0][1])
    },
    stop() {
      next = beats.length
      flick.aim(0)
    },
    rest: () => next === beats.length && flick.rest(),
    step(dt) {
      const end = age + dt
      while (next < beats.length && beats[next][0] <= end) {
        const [at, target] = beats[next++]
        flick.step(at-age)
        flick.aim(target)
        age = at
      }
      flick.step(end-age)
      age = end
    },
  }
}

function createMotion(called = false, sweep = 0) {
  const x = spring(10, 0)
  const y = spring(10, 0)
  const reveal = revealSpring()
  const racks = spring(9, 0, Number(called))
  const light = spring(21, 0, sweep)
  const channels = [x, y, reveal, racks, light]
  return {
    aim(nx, ny) {
      x.aim(nx)
      y.aim(ny)
    },
    summon(on, animate) {
      racks.aim(Number(on))
      if (on && animate) reveal.start()
    },
    animate(on) {
      light.aim(Number(on))
      if (!on) {
        x.aim(0)
        y.aim(0)
        reveal.stop()
      }
    },
    busy: () => channels.some((channel) => !channel.rest()),
    advance(dt) {
      for (const channel of channels) channel.step(dt)
    },
    pose() {
      const r = reveal.value
      const hand = 1 - 0.56*r*r/(0.24+r*r)
      return [
        0.16*x.value*hand + 0.20*r - 0.065*(1-racks.value)*light.value,
        -0.12*y.value*hand - 0.045*r,
        1 - 0.018*r, -6*r,
        racks.value, light.value, r, 0,
      ]
    },
  }
}

// Both consumers unproject from the same rendered pose, including the camera
// push and the vertical lift. Hit testing never uses the unsmoothed pointer.
const projection = `
fn projectInverse(q: vec2f, pose: vec4f) -> vec2f {
  let yaw = pose.x;
  let pitch = pose.y;
  let screen = q-vec2f(0,pose.w);
  let slope = vec2f(-sin(yaw),cos(yaw)*sin(pitch))/${FOCAL}.0;
  let a = vec2f(cos(yaw),0)-screen.x*slope;
  let b = vec2f(sin(yaw)*sin(pitch),cos(pitch))-screen.y*slope;
  return pose.z*vec2f(b.y*screen.x-a.y*screen.y,a.x*screen.y-b.x*screen.x)/(a.x*b.y-a.y*b.x);
}
`

function hitsSeal(e, pose) {
  if (e.button !== "left" || !e.inside) return false
  const [yaw, pitch, depth, lift] = pose
  const sx = (e.nx-0.5)*STAGE_W
  const sy = (e.ny-0.5)*STAGE_H-lift
  const cx = Math.cos(yaw), sn = Math.sin(yaw), sp = Math.sin(pitch)
  const dx = -sn/FOCAL, dy = cx*sp/FOCAL
  const ax = cx-sx*dx, ay = -sx*dy
  const bx = sn*sp-sy*dx, by = Math.cos(pitch)-sy*dy
  const det = ax*by-ay*bx
  const x = depth*(by*sx-ay*sy)/det
  const y = depth*(ax*sy-bx*sx)/det
  return Math.hypot(x-SEAL_X,y-SEAL_Y) <= 24
}

function driveMotion(now, visible, signal) {
  let motion = createMotion()
  let last
  let handle
  let returnAt
  let returnHandle
  let active = false
  let reduced = true
  let paused = false
  let called = false
  const acceptsAim = () => active && !reduced && !paused
  function cancelReturn() {
    if (returnHandle) task.cancel(returnHandle)
    returnHandle = undefined
  }
  function reset() {
    if (handle) task.cancel(handle)
    handle = undefined
    cancelReturn()
    last = undefined
    motion = createMotion(called, Number(active && !reduced && !paused))
  }
  function sample() {
    const time = now()
    if (last !== undefined) motion.advance(Math.max(0, time-last)/1000)
    last = time
  }
  function wake() {
    if (handle || !motion.busy()) return
    // Only an in-flight change needs JS samples. At equilibrium Rune drives
    // the optical sweep in WGSL, with no panel builds or binding writes.
    handle = task.spawn(async () => {
      while (motion.busy()) {
        await task.wait()
        if (!visible()) {
          active = false
          handle = undefined
          reset()
          return
        }
        sample()
        signal.Fire()
      }
      handle = undefined
    })
  }
  function recenter() {
    returnHandle = undefined
    if (!active || !visible()) return
    const left = returnAt-now()
    if (left > 0) {
      returnHandle = task.delay(left/1000, recenter)
      return
    }
    sample()
    motion.aim(0,0)
    wake()
  }
  return {
    configure(show, still) {
      if (show === active && still === reduced) return
      active = show
      reduced = still
      reset()
    },
    clear() {
      active = false
      paused = false
      called = false
      reset()
    },
    summon(on) {
      called = on
      if (!active || reduced) return reset()
      sample()
      motion.summon(on, !paused)
      wake()
    },
    aim(x,y) {
      if (!acceptsAim()) return
      sample()
      motion.aim(x,y)
      // Rune's surface gets moves over the card (or during capture), not
      // a leave event. Return to neutral when the hand stops guiding it.
      returnAt = last + 550
      if (!returnHandle) returnHandle = task.delay(0.55,recenter)
      wake()
    },
    toggle() {
      if (!active || reduced) return
      sample()
      paused = !paused
      if (paused) cancelReturn()
      motion.animate(!paused)
      wake()
    },
    pose: () => motion.pose(),
  }
}

module.exports = { STAGE_W, STAGE_H, driveMotion, hitsSeal, projection }
