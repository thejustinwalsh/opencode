//! Trusted local preview only. Use an effect slot for named uniform arrays and
//! isolated sampled image bindings.
use std::cell::RefCell;
use std::rc::{Rc, Weak};

use rune::compose::{DeviceKey, Frame};
use rune::render::EffectSite;
use rune::{El, el, wgpu};
use rune_psychoscript::NodeArgs;
mod input;
use input::{Binding, Input, MAX_BINDINGS, Resource, Sampler};
mod texture;
use texture::Textures;

use crate::App;
use crate::plugin_host::images::Images;

const TAG: u32 = 0x5348_0000;
const MAX_DRAWS: usize = 64;
// A refresh builds the replacement before releasing the mounted tree. Leave room
// for both plus a retained generation without increasing the GPU draw budget.
const MAX_SNAPSHOTS: usize = 3 * MAX_DRAWS;

pub fn is_mark(mark: u32) -> bool {
    mark & 0xffff_0000 == TAG
}

// A memoized El can leave the viewport and return without JS running. Its handler
// owns the input; the compositor only borrows it for a draw. Never keep a VM alive.
thread_local! {
    static INPUTS: RefCell<Vec<Weak<Input>>> = const { RefCell::new(Vec::new()) };
}

#[cfg(feature = "perf-monitor")]
pub fn estimated_bytes() -> usize {
    INPUTS.with_borrow(|slots| {
        slots.capacity() * size_of::<Weak<Input>>()
            + slots
                .iter()
                .filter_map(Weak::upgrade)
                .map(|input| input.estimated_bytes())
                .sum::<usize>()
    })
}

pub fn view(a: &mut NodeArgs, plugin: Rc<str>) -> Result<El, String> {
    let input = Rc::new(Input::decode(
        plugin,
        &a.data("shader").ok_or("expected shader object")?,
    )?);
    let (index, input) = INPUTS
        .with_borrow_mut(|slots| {
            // Region verification rebuilds the same view. Equal immutable inputs must
            // produce the same mark, even while the first tree is still mounted.
            for (index, weak) in slots.iter().enumerate() {
                if let Some(existing) = weak.upgrade()
                    && existing == input
                {
                    return Some((index, existing));
                }
            }
            let index = slots
                .iter()
                .position(|slot| slot.strong_count() == 0)
                .unwrap_or(slots.len());
            if index == MAX_SNAPSHOTS {
                return None;
            }
            if index == slots.len() {
                slots.push(Weak::new());
            }
            slots[index] = Rc::downgrade(&input);
            Some((index, input))
        })
        .ok_or("too many retained shader input snapshots")?;
    Ok(el().effect(TAG | index as u32).on_unmount_any(move |tx| {
        // Clones share this lease; dropping the last handler releases the source.
        let _lease = &input;
        tx.live_only();
    }))
}

#[derive(Default)]
pub struct Shaders {
    device: Option<DeviceKey>,
    slots: Vec<Slot>,
    textures: Textures,
    used: usize,
    time: f32,
    animated: bool,
}

struct Slot {
    source: Rc<str>,
    format: wgpu::TextureFormat,
    // Moving a generated declaration into author WGSL leaves the combined source
    // unchanged but changes validation and the host layout, even for failed slots.
    binding_count: usize,
    program: Option<Program>,
}

impl Shaders {
    pub fn active(&self) -> bool {
        !self.slots.is_empty()
    }
    pub fn animating(&self) -> bool {
        self.animated
    }

    pub fn begin(&mut self, f: &Frame<'_, App>) -> bool {
        if self.slots.is_empty() && INPUTS.with_borrow(Vec::is_empty) {
            return false;
        }
        if !f.effect_slots().any(|slot| is_mark(slot.mark)) {
            *self = Self::default();
            return false;
        }
        if self.device != Some(f.device_key()) {
            *self = Self::default();
            self.device = Some(f.device_key());
            #[cfg(feature = "perf-monitor")]
            {
                let shared = &rune::Tracked::untracked(&f.rt.state.plugins).shared;
                *shared.shader_texture_heap.borrow_mut() = Rc::downgrade(&self.textures.heap);
            }
        }
        self.textures.begin();
        self.used = 0;
        self.animated = false;
        self.time = f.rt.clock() as f32;
        true
    }

    pub fn finish(&mut self) {
        self.slots.truncate(self.used);
        self.textures.finish();
    }

    pub fn draw(
        &mut self,
        pass: &mut wgpu::RenderPass<'_>,
        site: &EffectSite<'_>,
        queue: &wgpu::Queue,
        device: &wgpu::Device,
        images: &Images,
    ) {
        let index = (site.mark & 0xffff) as usize;
        let Some(input) = INPUTS.with_borrow(|slots| slots.get(index).and_then(Weak::upgrade))
        else {
            return;
        };
        // Even two copies of the same El need distinct buffers: queue writes precede submission.
        let n = self.used;
        if n == MAX_DRAWS {
            return;
        }
        if let Some(offset) = self.slots[n..].iter().position(|s| {
            s.format == site.format
                && s.binding_count == input.bindings.len()
                && (Rc::ptr_eq(&s.source, &input.source) || s.source == input.source)
        }) {
            self.slots.swap(n, n + offset);
        } else {
            let program = match Program::compile(device, site.format, &input) {
                Ok(p) => Some(p),
                Err(error) => {
                    eprintln!("ui.surface shader: {error}");
                    None
                }
            };
            let slot = Slot {
                source: input.source.clone(),
                format: site.format,
                binding_count: input.bindings.len(),
                program,
            };
            // The displaced slot may still be needed later in effect encoding order.
            // Keep the unused suffix until finish can discard what did not draw.
            self.slots.insert(n, slot);
        }
        self.used += 1;
        let Some(program) = &mut self.slots[n].program else {
            return;
        };
        let Some(mut prepared) = self.textures.prepare(images, &input.owner, &input.bindings, device)
        else {
            program.bind = None;
            return;
        };
        if !program.update(device, queue, &input.bindings, |i, name| {
            self.textures
                .resolve(prepared[i].take()?, device, queue, name)
        }) {
            return;
        }
        let Some(bind) = &program.bind else { return };
        self.animated |= input.animated;
        let i = site.instance;
        let frame = Uniform {
            rect: i.rect,
            viewport: [
                site.origin[0],
                site.origin[1],
                site.size[0] as f32,
                site.size[1] as f32,
            ],
            clip: i.clip,
            fade: i.fade,
            clock: [
                if input.animated { self.time } else { 0.0 },
                f32::from(site.srgb_blend),
                site.fade_stops[0],
                site.fade_stops[1],
            ],
        };
        queue.write_buffer(&program.frame, 0, bytemuck::bytes_of(&frame));
        pass.set_pipeline(&program.pipeline);
        pass.set_bind_group(0, bind, &[]);
        pass.draw(0..4, 0..1);
    }
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Uniform {
    rect: [f32; 4],
    viewport: [f32; 4],
    clip: [f32; 4],
    fade: [u32; 4],
    clock: [f32; 4],
}

struct Program {
    pipeline: wgpu::RenderPipeline,
    frame: wgpu::Buffer,
    layout: wgpu::BindGroupLayout,
    resources: Vec<GpuResource>,
    trace: bool,
    bind: Option<wgpu::BindGroup>,
}

enum GpuResource {
    Uniform(UniformArray),
    Texture(u64),
    Sampler(Sampler, wgpu::Sampler),
}

const LABEL: Option<&str> = Some("ui.surface shader");
const UNIFORM: wgpu::BindingType = wgpu::BindingType::Buffer {
    ty: wgpu::BufferBindingType::Uniform,
    has_dynamic_offset: false,
    min_binding_size: None,
};

impl Program {
    fn compile(
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        input: &Input,
    ) -> Result<Self, String> {
        let source = &input.source;
        // Author code first so diagnostics point at the original line numbers.
        let text = format!(
            "{source}\n{}\n{}",
            rune::render::CLIP_WGSL,
            include_str!("shader.wgsl")
        );
        let module =
            wgpu::naga::front::wgsl::parse_str(&text).map_err(|e| e.emit_to_string(&text))?;
        if module.entry_points.len() != 2
            || module
                .global_variables
                .iter()
                .filter(|(_, v)| v.binding.is_some())
                .count()
                != 1 + input.bindings.len()
        {
            return Err("define shade without extra entry points or bindings".into());
        }
        use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
        Validator::new(ValidationFlags::all(), Capabilities::default())
            .validate(&module)
            .map_err(|e| e.emit_to_string(&text))?;
        let (program, errors) = wgpu::health::with_error_scopes(device, || {
            Self::new(device, format, text, &input.bindings)
        });
        if let Some(error) = errors.validation.or(errors.internal).or(errors.memory) {
            return Err(error.to_string());
        }
        if program.trace {
            eprintln!("ui.surface shader: compiled pipeline");
        }
        Ok(program)
    }

    fn new(
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        source: String,
        bindings: &[Binding],
    ) -> Self {
        let label = LABEL;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label,
            source: wgpu::ShaderSource::Wgsl(source.into()),
        });
        let entries: Vec<_> = std::iter::once(UNIFORM)
            .chain(bindings.iter().map(|b| match b.resource {
                Resource::Uniform(_) => UNIFORM,
                Resource::Texture { .. } => wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                Resource::Sampler(_) => {
                    wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering)
                }
            }))
            .enumerate()
            .map(|(i, ty)| wgpu::BindGroupLayoutEntry {
                binding: i as u32,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty,
                count: None,
            })
            .collect();
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label,
            entries: &entries,
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label,
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label,
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("preview_vs"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("preview_fs"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleStrip,
                ..Default::default()
            },
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let buffer = |size| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label,
                size,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let frame = buffer(size_of::<Uniform>() as u64);
        let resources = bindings
            .iter()
            .map(|b| match &b.resource {
                Resource::Uniform(values) => GpuResource::Uniform(UniformArray {
                    buffer: buffer(size_of_val(&**values) as u64),
                    previous: Box::default(),
                }),
                Resource::Texture { .. } => GpuResource::Texture(0),
                Resource::Sampler(config) => {
                    GpuResource::Sampler(*config, make_sampler(device, *config))
                }
            })
            .collect();
        Self {
            pipeline,
            frame,
            layout,
            resources,
            trace: crate::flag("--plugin-shader-trace"),
            bind: None,
        }
    }

    fn update(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        bindings: &[Binding],
        mut image_view: impl FnMut(usize, &str) -> Option<(u64, wgpu::TextureView)>,
    ) -> bool {
        let mut views: [Option<wgpu::TextureView>; MAX_BINDINGS] = Default::default();
        let mut changed = self.bind.is_none();
        for (i, (gpu, binding)) in self.resources.iter_mut().zip(bindings).enumerate() {
            match (gpu, &binding.resource) {
                (GpuResource::Uniform(uniform), Resource::Uniform(values)) => {
                    let bytes = uniform.update(queue, values);
                    if self.trace {
                        eprintln!("ui.surface shader: {} {bytes} bytes", binding.name);
                    }
                }
                (GpuResource::Texture(previous), Resource::Texture { .. }) => {
                    let Some((id, view)) = image_view(i, &binding.name) else {
                        self.bind = None;
                        return false;
                    };
                    views[i] = Some(view);
                    changed |= *previous != id;
                    *previous = id;
                }
                (GpuResource::Sampler(previous, sampler), Resource::Sampler(config)) => {
                    if previous != config {
                        *sampler = make_sampler(device, *config);
                        *previous = *config;
                        changed = true;
                    }
                }
                _ => unreachable!("generated WGSL keys the binding layout"),
            }
        }
        if !changed {
            return true;
        }
        let entries: Vec<_> = std::iter::once(self.frame.as_entire_binding())
            .chain(
                self.resources
                    .iter()
                    .zip(&views)
                    .map(|(gpu, view)| match gpu {
                        GpuResource::Uniform(uniform) => uniform.buffer.as_entire_binding(),
                        GpuResource::Texture(_) => {
                            wgpu::BindingResource::TextureView(view.as_ref().unwrap())
                        }
                        GpuResource::Sampler(_, sampler) => wgpu::BindingResource::Sampler(sampler),
                    }),
            )
            .enumerate()
            .map(|(i, resource)| wgpu::BindGroupEntry {
                binding: i as u32,
                resource,
            })
            .collect();
        let (bind, errors) = wgpu::health::with_error_scopes(device, || {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: LABEL,
                layout: &self.layout,
                entries: &entries,
            })
        });
        if let Some(error) = errors.validation.or(errors.internal).or(errors.memory) {
            eprintln!("ui.surface shader bindings: {error}");
            self.bind = None;
            return false;
        }
        self.bind = Some(bind);
        true
    }
}

fn make_sampler(device: &wgpu::Device, config: Sampler) -> wgpu::Sampler {
    device.create_sampler(&wgpu::SamplerDescriptor {
        label: LABEL,
        address_mode_u: config.address,
        address_mode_v: config.address,
        mag_filter: config.filter,
        min_filter: config.filter,
        ..Default::default()
    })
}

struct UniformArray {
    buffer: wgpu::Buffer,
    previous: Box<[f32]>,
}

impl UniformArray {
    // Layout changes create a new program, so only the first write can differ in size.
    // Compare bits (including signed zero), then upload the smallest enclosing f32 span.
    fn update(&mut self, queue: &wgpu::Queue, values: &[f32]) -> usize {
        if self.previous.is_empty() {
            self.previous = values.into();
            queue.write_buffer(&self.buffer, 0, bytemuck::cast_slice(values));
            return size_of_val(values);
        }
        if bytemuck::cast_slice::<_, u32>(values) == bytemuck::cast_slice::<_, u32>(&self.previous)
        {
            return 0;
        }
        let mut dirty = values
            .iter()
            .zip(self.previous.iter())
            .enumerate()
            .filter_map(|(i, (a, b))| (a.to_bits() != b.to_bits()).then_some(i));
        let Some(first) = dirty.next() else { return 0 };
        let last = dirty.next_back().unwrap_or(first);
        let span = &values[first..=last];
        self.previous[first..=last].copy_from_slice(span);
        queue.write_buffer(&self.buffer, (first * 4) as u64, bytemuck::cast_slice(span));
        size_of_val(span)
    }
}
