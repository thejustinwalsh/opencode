# LAZERS · Visuals

Native Rune preview for the shader-enabled Desktop fork. No bundle step or web view.
From `packages/desktop`, launch the **fork binary**, not installed Desktop:

```sh
"$FORK_DESKTOP" --plugin-shaders --plugin-dir "$PWD/examples/shaders"
```

`FORK_DESKTOP` is the absolute path to the compiled `opencode-desktop` executable.
Open a session, then use the command palette:

| Palette title                       | Command ID                       |
| ----------------------------------- | -------------------------------- |
| LAZERS: Radar · Synthetic demo      | `lazers-visuals.radar-demo`      |
| LAZERS: Trajectory · Synthetic demo | `lazers-visuals.trajectory-demo` |
| LAZERS: Radar                       | `lazers-visuals.radar`           |
| LAZERS: Trajectory                  | `lazers-visuals.trajectory`      |

## Public capture

Use **Synthetic demo** only. Both commands start in Relay, with no RPC.
Expand the pane to about 1000 × 800 points. Frame only the panel, keeping the
**SYNTHETIC DEMO** heading visible and the surrounding workspace out of frame.
Relay opens four seconds into the same 16-second synthetic run on either panel.
Six workers are already active. New waves launch at +0.8 and +3.4 seconds;
watch beams arrive, then return to the core during verification. At +11.8 seconds
all twelve have passed. The final frame holds at +12 seconds. Replay restarts
the score. Pause, List and Next / Prev freeze it for inspection. Play resumes
following incoming events. Reduced motion (`--reduced-motion`) shows the final
state without scheduling playback.

For repeatable headless capture, set `DESKTOP_ROOT` to the fork's `packages/desktop`
and run from `packages/desktop`. Point `--plugin-dir` at the **parent** of `visuals`.

```sh
capture=$(mktemp -d)
unset OPENCODE_SERVER_URL
for panel in radar trajectory; do
  cat > "$capture/$panel.json" <<EOF
{"events":[
  {"t":0.4,"type":"key","name":"k","cmd":true},
  {"t":0.7,"type":"type","text":"LAZERS","every":0.025},
  {"t":1.25,"type":"tap","key":"palette-row-command:lazers-visuals.$panel-demo"},
  {"t":1.85,"type":"drag","key":"side-resize","dx":-184,"dur":0.35}
]}
EOF
  RUNE_DIRS_ROOT="$capture/profile" OPENCODE_RUNE_OTEL=0 OPENCODE_RUNE_HOLD_UPDATER_DORMANT=1 \
    "$FORK_DESKTOP" --fixture "$DESKTOP_ROOT/apps/desktop/assets/fixture.json" \
    --scene session --size 1440x890 --scale 1 --theme dark \
    --plugin-shaders --plugin-dir "$PWD/examples/shaders" --script "$capture/$panel.json" \
    --snap "$capture/$panel.png" --at 8.8
done
```

The script opens the panel at 1.25 s and finishes resizing at 2.2 s. For video,
replace `--snap … --at 8.8` with `--video "$capture/$panel.mp4" --fps 60 --frames 870`.
Crop to the panel before sharing. Omit `--plugin-shaders` to check native fallback.

## Surface contract

Relay uploads its entire score once (12 stations or 60 events), then advances
the visible count and selection at event boundaries. The shader uses the window
clock plus an offset in seconds; paused frames receive zero host time.

```js
const bindings = [
  { name: "controls", type: "vec4f", count: 1, values: [n, selection, animated ? 1 : 0, offset] },
  { name: "points", type: "vec4f", count: flatGeometry.length / 4, values: flatGeometry },
  { name: "inks", type: "vec4f", count: 3, values: themeColors },
]
ui.surface({ w, h, label, shader: { source, bindings, animated } }, fallbackNode)
```

`controls[0].y` is one-based; point `i` lives at `points[i-1]`. Selection and
motion changes reuse the geometry binding. The palette resolves on load and
`Theme.Changed`; no source or geometry changes with the theme. An opaque
`bg-base` is required for the unmarked plot to match its surroundings exactly.
For translucent custom `bg-base` tokens, the shader uses the token's RGB as
opaque; List uses native theme compositing. Plot marks blend toward theme inks
instead of adding light.
The binding stores three normalized sRGB background channels and nine packed
RGB24 colors in three `vec4` slots (64 slots with Relay Trajectory geometry).
The native keys and plot share contrast-adjusted status and lane colors.
JavaScript never schedules animation frames.
The fork can show the native list if it cannot render the shader. Select List
to scroll the full list: the automatic shader fallback is visual only.
List also bypasses an empty surface on pre-shader hosts. Select Plot to return.
Both presentations count the attempts by state or events by lane in the
current view. Trajectory reports the latest event's start relative to the
first event, not the full plot scale.

## Reading snapshots, Prism and Eclipse

Prism is a dense fan-out; Eclipse is a quieter run with longer gaps.

- **Radar:** the hub is the project. Each spoke is one active attempt, newest
  first, clockwise from upper right. Radius separates marks, not elapsed time.
  Color encodes state; call count increases beacon size and pulse rate, saturating
  at 36 calls. The brighter spoke and double ring identify the selection.
- **Trajectory:** left to right is elapsed time from the first plotted event.
  Runtime groups transitions, effects and progress. Model includes retries and
  errors. Dots mark starts, bars mark observed intervals, and peaks merge close
  events. Motion illustrates density, not playback or ongoing execution.

## Project snapshots

Select Project snapshot and press Read. Refresh replaces the window on demand.
Radar reads the 12 most recent active `radar.assignments`. Trajectory offers
16 recent `tasks.schedule` tasks and plots timed rows in the last 48
`trajectory.events` of the selected task. No polling, transcript reads or
inference. Failed reads never substitute a demo.

The active server must expose LAZERS `lazers.streams` and authorize project
reads for that session, including `lz-inspect-trajectory` for events.
Rune requires `server-write` because `Server.RpcAsync` uses POST, here only
to open and close bounded read streams. The frame projection in `snapshot.js`
tracks `src/streams/frame.ts` and the slot order in `src/streams/sources/*-ref.ts`.
