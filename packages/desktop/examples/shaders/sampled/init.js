const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const width = 32;
const ramps = [
    [[13, 22, 38], [38, 128, 148], [244, 222, 156]],
    [[35, 8, 42], [177, 48, 95], [255, 166, 86]],
];

function paletteBytes(ramp) {
    const bytes = new Uint8Array(width * 4);
    for (let i = 0; i < width; i++) {
        const x = 2 * i / (width - 1);
        const segment = x < 1 ? 0 : 1;
        for (let channel = 0; channel < 3; channel++) {
            const start = ramp[segment][channel];
            bytes[i * 4 + channel] = Math.round(start + (ramp[segment + 1][channel] - start) * (x - segment));
        }
        bytes[i * 4 + 3] = 255;
    }
    return bytes;
}

function noiseBytes() {
    const bytes = new Uint8Array(16 * 16 * 4);
    let state = 127;
    for (let i = 0; i < bytes.length; i++) {
        state = (state * 25173 + 13849) & 65535;
        bytes[i] = state >>> 8;
    }
    // A packed word, not a color. Zero alpha must preserve the other bytes.
    bytes[0] = 19;
    bytes[1] = 173;
    bytes[2] = 241;
    bytes[3] = 0;
    return bytes;
}

const source = `
fn shade(uv: vec2<f32>, size: vec2<f32>, time: f32) -> vec4<f32> {
    let raw = textureLoad(noise, vec2<i32>(0, 0), 0);
    if any(vec4<u32>(round(raw * 255.0)) != vec4<u32>(19, 173, 241, 0)) {
        return vec4<f32>(1.0, 0.0, 1.0, 1.0);
    }
    let tiled = textureSampleLevel(noise, nearestRepeat, uv * vec2<f32>(7.0, 2.0) + vec2<f32>(time * 0.12, 0.0), 0.0).r;
    let ridge = 0.5 + 0.37 * sin(uv.x * 23.0 - time * 2.0 + uv.y * 4.0);
    let linear = textureSampleLevel(palette, linearClamp, vec2<f32>(ridge + 0.4 * (tiled - 0.5), 0.5), 0.0).rgb;
    let low = linear * 12.92;
    let high = 1.055 * pow(linear, vec3<f32>(1.0 / 2.4)) - 0.055;
    return vec4<f32>(select(high, low, linear <= vec3<f32>(0.0031308)), 1.0);
}`;

module.exports = plugin.defineWindow((ctx) => {
    const Images = ctx.GetService("Images");
    const palette = Images.CreateSurface(width, 1);
    const noise = Images.CreateSurface(16, 16);
    let nextRamp = 1;
    function updatePalette(index) {
        return Images.UpdateRgba(palette, paletteBytes(ramps[index]), width, 1);
    }
    const ready = palette != null && noise != null &&
        updatePalette(0) && Images.UpdateRgba(noise, noiseBytes(), 16, 16);
    const bindings = [
        { name: "palette", type: "texture2d", image: palette },
        { name: "noise", type: "texture2d", image: noise, encoding: "data" },
        { name: "linearClamp", type: "sampler", filter: "linear", addressMode: "clamp-to-edge" },
        { name: "nearestRepeat", type: "sampler", filter: "nearest", addressMode: "repeat" },
    ];
    ctx.AddSlot({
        id: "sampled",
        at: "window.bottom",
        render: () => ready ? ui.surface({
            key: "shader-sampled",
            label: "Animated sampled palette; click to swap colors",
            w: "full",
            h: 72,
            shader: { source, bindings, animated: true },
            placeholder: "#232431",
            onPointerDown: () => {
                // Same ImageId and shader; no contribution refresh.
                if (updatePalette(nextRamp)) nextRamp = 1 - nextRamp;
            },
        }, ui.text("Sampled shader unavailable")) : ui.text("Sampled images unavailable"),
    });
});
