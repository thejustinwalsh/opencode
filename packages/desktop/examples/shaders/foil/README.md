# Pelagic Archive · DeepSeek

**MR DEEPSEEKS** · Eclipse foil · 500/500. An original abyssal whale and
its signature power, **500 DeepSeeks**, inspired by OpenCode’s
**“mr deepseeks”** post and its gold button and multiplying workers.
The illustration and animated racks are original; lettering uses Inter.
The racks have 500 positions. In the offline fixture they are all holograms;
in a connected run the gold seal and **Spawn** offer the same one-agent call.

## Run the card offline

From `packages/desktop` on macOS, build the fork and open the bundled session fixture:

```sh
export OPENCODE_RUNE_BUNDLE_I18N=1
cargo build --profile dev-fast -p opencode-desktop --no-default-features --features knobs
RUNE_BIN="${CARGO_TARGET_DIR:-$PWD/target}/dev-fast/opencode-desktop"
RUNE_FIXTURE="$PWD/apps/desktop/assets/fixture.json"
demo="$PWD/examples/shaders/foil"
scratch="$(mktemp -d)"
RUNE_DIRS_ROOT="$scratch/profile" OPENCODE_RUNE_OTEL=0 OPENCODE_RUNE_HOLD_UPDATER_DORMANT=1 \
  "$RUNE_BIN" --fixture "$RUNE_FIXTURE" --scene session --size 1440x890 \
  --theme dark --plugin-dir "$demo" --plugin-shaders
```

Press **Command-K**, choose **DeepSeek: Open foil card**, move the pointer over the card, then press **Spawn**. The fixture plays the reveal locally. To replay it automatically, append `--script "$demo/replay-controls.json" --snap "$scratch/card.png" --at 3.38` to the launch command.

For typography comparisons, capture at both `--scale 1` and `--scale 2`
without resizing the crops. Add `--reduced-motion` for a flat card. To hold
a strong tilt, append `{"t":2,"type":"move","x":1256,"y":762}` to the replay
events and capture at `--at 2.4` at the default viewport size. Record hashes
of the executable, fixture, inputs and captures; keep the captures private.

| Inspect | Replay |
| --- | --- |
| Idle spectral sweep | Use `replay.json`, compare `--at 2.5` to `--at 3.5`. The geometry holds still; light crosses the rim and lettering while the whale stays readable. |
| Pointer reversals and reveal | Use `replay-controls.json` at the default size. The pointer reverses between `1.8s` and `2s` and centers at `2.55s`. The seal triggers the reveal at `3.15s`. Sample consecutive frames across `3.15–3.8s` to see the tilt, foil sweep and soft return. At `6.55s` the Spawn button plays the offline reveal again. |
| Pause and resume | The seal focuses the card. The replay presses **P** at `4.4s` and `5.85s`. At `5.4s` and `5.7s` the card should look identical; after resume the light moves again. |
| Native accessibility | Tab to **Spawn** for the same action as the seal. Focus the card and press **P** to pause or resume. Its accessible name gives the title, edition, serial and power copy. |
| Still foil and light theme | Add `--reduced-motion --theme light --size 1040x750` to the first command. The shader remains visible without drift or pointer tilt. Spawn remains available. |

Pause eases the card to neutral and the light to a still frame. Reduced motion
starts there and shows the full rack immediately on Spawn. The seal hit test
unprojects the pointer through the same spring pose as the shader; press and
release on the seal. The native Spawn button is independent of card pose.
Sampled PNG intervals (including at 120 fps) are virtual replay time, not
measured window presentation cadence.

## Connected sessions

The example has server-write capability. With a connected service, Spawn can request one real, tool-free DeepSeek call after confirmation. Check the project, inherited instructions, model and potential charges before consenting. The fixture needs no account. The public example does not simulate a subagent count.

## Renderer

One `ui.surface` covers the card and its overscan. Inverse perspective maps
screen coordinates into a common card plane; native chrome stays outside that
projection. Glyph Slug evaluates the original quadratic art and Inter's
TrueType outlines. Text uses the font's own advances and pair spacing, with
light tracking on small labels. The GPU reads geometry and layout, not a
bitmap or a distance field. Diffraction, etched texture, atmospheric
glow, and the drop shadow are procedural material effects. The glancing light
adds analytic bloom and an optical streak at the eye and seal; these halos
need no framebuffer texture or blur pass.
The wake lights a 25 × 20 grid in five banks, growing the lit depth in each
bank rather than adding draw calls. Paused and reduced-motion summons show
the full rack without a sweep.

The plugin passes **seven vec4f slots** (two motion controls and five theme) and an
immutable `encoding: "data"` texture. Four linear RGBA8 channels store one
little-endian word: signed fixed-point coordinates (1/16384 em), Glyph's
16-bit reference offsets and counts, or layout indices and pen offsets. The
bounded, minified source must not exceed 16,384 UTF-8 bytes.
Native semantic tokens color the surrounding UI. Cached, resolved sRGB theme
colors supply the gallery, cardstock and type; the optical pigments stay
independent. The title and power are foil-stamped: diffraction and glints
follow the card light inside their stems while leaving edges and counters
alone. Small copy uses steady ink. On pointer or reveal changes, the plugin
samples closed-form damped springs on Rune's frame callbacks; target changes
carry position and velocity, and dropped frames cross each reveal beat at its
scheduled time. The frame task stops once the springs settle or the panel
hides. Rune's shader clock drives the optical idle without JS updates.
`--plugin-shader-trace` shows one font texture upload on first draw and writes
to `controls` during spring motion; steady frames leave named bindings unchanged.

The checked-in renderer is extracted from Glyph’s generated Pixi3D WGSL
(see [notices](THIRD-PARTY-NOTICES.md)). It keeps both signed axis
contributions, both band evaluations, and Glyph's weighted coverage and render
functions. Rune supplies packed control points in place of the Pixi textures.
Art uses one unsorted band per axis; each font glyph has four bands per axis.
A rejected curve advances to the next reference instead of terminating the
unsorted band. A horizontal lookup selects only the glyphs intersecting the
pixel footprint. Text uses the length of the screen-space gradient for each
card axis, computed before coverage branches, so rotation does not broaden
its edges.

### Regenerate and validate

From `packages/desktop`, define this helper so a failed extraction leaves
the checked-in output intact:

```sh
regenerate() (
  output="$1"
  shift
  tmp="$(mktemp "${output}.XXXXXX")" || exit 1
  trap 'rm -f "$tmp"' EXIT
  bun "$@" > "$tmp" && mv "$tmp" "$output"
)
```

With the pinned Glyph checkout, regenerate the extracted source:

```sh
regenerate examples/shaders/foil/slug.js examples/shaders/foil/extract-slug.mjs \
  "$GLYPH_ROOT/packages/glyph/src/pixi3d/generated/shaders.ts"
```

Regenerate the font texture data with the vendored WOFF sources and the
CommonJS `dist/opentype.js` from `opentype.js@1.3.4` (set `OPENTYPE_JS` to its
path). The extractor checks SHA-256 for all three inputs. Run it again if
the card copy or layout changes.

```sh
regenerate examples/shaders/foil/type-data.js examples/shaders/foil/extract-type.mjs "$OPENTYPE_JS"
```
