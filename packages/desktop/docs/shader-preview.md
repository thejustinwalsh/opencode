# Native surface shader preview

Try the [DeepSeek foil card](../examples/shaders/foil/README.md) offline, or open [Radar and Trajectory](../examples/shaders/visuals/README.md) with synthetic data.

From `packages/desktop`, start a debug build with a directory containing **only trusted local plugins**:

```sh
OPENCODE_RUNE_BUNDLE_I18N=1 cargo run --profile dev-fast -p opencode-desktop --no-default-features --features knobs -- --live --plugin-dir "$PWD/examples/shaders" --plugin-shaders --plugin-hot
```

Click the moving line at the foot of the window once to change color and again to change amplitude. Edit `wave/init.js` to try another formula. Set `animated: false` to freeze time at zero. Remove `--plugin-shaders` and restart to see the fallback. Release and web builds and bundled, override, installed and package plugins cannot run these shaders.

The strip next to the wave samples a linear/clamp palette through nearest/repeat noise. Click that strip to swap palettes while it keeps moving. The click updates the same image handle without refreshing the contribution. A solid magenta strip means the shader did not recover the packed RGBA probe word in the noise texture.

`ui.surface({w, h, shader: {source, bindings, animated}}, fallbackNode)` uses normal surface layout, pointer, wheel and keyboard handlers. Do not combine `shader` with `image` or `src`. Bundle WGSL in your plugin as a string (up to 16 KiB). Define `fn shade(uv: vec2<f32>, size: vec2<f32>, time: f32) -> vec4<f32>` and return opaque sRGB. UV runs from (0,0) at top left to (1,1) at bottom right. Size is in device pixels and time is the window clock in seconds.

A shader fallback is visual only, including when shaders are disabled or compilation fails. Its entire subtree still draws but cannot receive pointer events or keyboard focus and is omitted from the accessibility tree. Put the accessible `label` and input handlers on `ui.surface`, and place interactive controls outside it. Image and `src` fallbacks are unchanged.

Each optional binding `{name: "points", type: "vec4f", count: 2, values: [0,0,0,0, 1,1,1,1]}` creates a WGSL global `points: array<vec4<f32>, 2>`. Index even a single vector with `[0]`. Use up to eight unique WGSL identifiers (1–32 ASCII letters, digits or underscores starting with a letter), at most 64 vectors total and exactly four finite floats per vector. Do not declare bindings or entry points yourself. Keep source, order, names and counts stable; replace values and refresh the contribution on edits. Animation needs no JS timer.

| Binding descriptor | Generated WGSL global |
| --- | --- |
| `{name: "palette", type: "texture2d", image: palette}` | `var palette: texture_2d<f32>` |
| `{name: "noise", type: "texture2d", image: noise, encoding: "data"}` | `var noise: texture_2d<f32>` |
| `{name: "smooth", type: "sampler", filter: "linear", addressMode: "clamp-to-edge"}` | `var smooth: sampler` |

Samplers choose `nearest` or `linear` for minification and magnification, and `repeat` or `clamp-to-edge` on both axes. A shader can use any declared sampler with any declared texture. Textures and samplers count toward the same eight bindings as vectors. Changing image handles, texture encoding or sampler settings does not change the pipeline layout.

Use `Images.FromRgba` (after load) or a handle populated by `Images.UpdateRgba`, including `Images.CreateSurface`. Encoded images, decoded URLs/files, video, empty surfaces and another plugin's handles are not sampled. The image origin is top left. Original straight-alpha RGBA bytes go directly from the image store or Rune's borrowed raw `Pixels::with_rgba` frame into a dedicated GPU texture via `Queue::write_texture`. No atlas region, converted mip, or GPU readback is used. The resident texture is shared by same-window draws and updated only when the image content version changes. A resize replaces the texture and bind group, not the shader pipeline.

Default `encoding: "srgb"` samples sRGB color with hardware RGB decode and no premultiplication. The shader still returns sRGB, so convert sampled linear colors back before returning them. For packed data, `encoding: "data"` uses `rgba8unorm` *without* sRGB decode or premultiplication. Use `vec4<u32>(round(textureLoad(noise, coord, 0) * 255.0))` to recover all four bytes, including RGB when alpha is zero. Filtered samples do not preserve packed data.

Each texture is limited to 2048 pixels per side (or the device limit if lower) and 4 MiB. The active frame admits up to 16 MiB of distinct textures per window, counting different encodings separately. Missing, foreign, released, unsupported and over-limit textures leave the visual fallback visible. Unused textures are released after the frame; device reset clears all GPU resources and reuploads from still-owned inputs on demand.

Add `--plugin-shader-trace` to log compiled pipelines and binding uploads. With the wave example, after initial uploads, expect zeros on steady frames, four bytes for `controls` on the first click and four for `points` on the second. For the sampled strip, expect `texture palette 128 bytes` and `texture noise 1024 bytes` on first draw, nothing for textures on steady frames, and only `texture palette 128 bytes` when clicked. There should be no pipeline compile on the palette click. The separate frame uniform carries time and layout.

This is not a sandbox. Never interpolate external input into source or load downloaded shaders. Compilation is synchronous and expensive or nonterminating code can stall the GPU. Each window admits up to 64 shader surfaces per frame in effect encoding order. Rune may encode isolated layers first, so admission does not necessarily follow visual stacking order. Additional surfaces show their fallback. The UI thread can hold 192 distinct input snapshots so a full set can refresh while old views are still mounted. Equal snapshots share a lease; dropping the last view frees it for reuse. Invalid bindings and compilation failures leave the fallback visible and print `ui.surface shader` diagnostics to stderr; change the source or layout to retry. Rune releases unused pipelines on the next draw and on GPU reset.
