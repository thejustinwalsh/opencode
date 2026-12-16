struct PreviewFrame {
    rect: vec4<f32>,
    viewport: vec4<f32>,
    clip: vec4<f32>,
    fade: vec4<u32>,
    clock: vec4<f32>,
}
@group(0) @binding(0) var<uniform> preview: PreviewFrame;

@vertex fn preview_vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let uv = vec2<f32>(f32(index & 1u), f32(index >> 1u));
    let p = (preview.rect.xy + uv * preview.rect.zw - preview.viewport.xy) / preview.viewport.zw;
    return vec4<f32>(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}

@fragment fn preview_fs(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let p = pos.xy + preview.viewport.xy;
    let uv = (p - preview.rect.xy) / preview.rect.zw;
    let color: vec4<f32> = shade(uv, preview.rect.zw, preview.clock.x);
    let c = saturate(color.rgb);
    let linear = select(pow((c + 0.055) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
    let coverage = clip_alpha_stops(p, preview.clip, preview.fade, preview.clock.zw);
    return vec4<f32>(select(linear, c, preview.clock.y > 0.5), 1.0) * coverage;
}
