const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const source = `
fn shade(uv: vec2<f32>, size: vec2<f32>, time: f32) -> vec4<f32> {
    let y = 0.5 + points[0].x * sin(uv.x * 32.0 - time * 3.0);
    let ink = 1.0 - smoothstep(1.0, 3.0, abs(y - uv.y) * size.y);
    let tint = vec3<f32>(controls[0].x, 0.9, 0.8);
    return vec4<f32>(mix(vec3<f32>(0.06, 0.1, 0.16), tint, ink), 1.0);
}`;

module.exports = plugin.defineWindow((ctx) => {
    let step = 0;
    const wave = ctx.AddSlot({
        id: "wave",
        at: "window.bottom",
        render: () => ui.surface({
            key: "shader-wave",
            w: "full",
            h: 64,
            shader: {
                source,
                animated: true,
                bindings: [
                    { name: "controls", type: "vec4f", count: 1, values: [step === 0 ? 0.2 : 1, 0, 0, 0] },
                    { name: "points", type: "vec4f", count: 2, values: [step === 2 ? 0.4 : 0.16, 0, 0, 0, 0, 0, 0, 0] },
                ],
            },
            onPointerDown: () => {
                step = (step + 1) % 3;
                wave.Refresh();
            },
        }, ui.text("Shader preview unavailable")),
    });
});
