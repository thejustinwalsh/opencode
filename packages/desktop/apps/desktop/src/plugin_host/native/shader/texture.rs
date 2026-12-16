//! Dedicated, single-mip images. Rune's atlas slots can share a page with other
//! plugins and their pixels can be color-converted or premultiplied. Instead,
//! upload the original owned RGBA bytes on content changes only.
use std::{collections::HashMap, sync::Arc};

use rune::wgpu;

use super::input::{Binding, MAX_BINDINGS, Resource};
use crate::plugin_host::images::{Images, ShaderRgba, ShaderRgbaVersion};

const MAX_SIDE: u32 = 2048;
const MAX_IMAGE_BYTES: usize = 4 << 20;
const MAX_FRAME_BYTES: usize = 16 << 20;

#[derive(Default)]
pub(super) struct Textures {
    images: HashMap<(u32, bool), Sample>,
    frame_bytes: usize,
    next_view: u64,
    #[cfg(feature = "perf-monitor")]
    pub heap: std::rc::Rc<std::cell::Cell<usize>>,
}

struct Sample {
    used: bool,
    _lease: Arc<()>,
    resident: Option<Resident>,
}

pub(super) struct Prepared<'a> {
    key: (u32, bool),
    rgba: ShaderRgba<'a>,
    lease: Arc<()>,
    len: usize,
}

struct Resident {
    size: [u32; 2],
    version: ShaderRgbaVersion,
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    view_id: u64,
}

impl Textures {
    pub fn begin(&mut self) {
        self.frame_bytes = 0;
        for sample in self.images.values_mut() {
            sample.used = false;
        }
    }

    pub fn finish(&mut self) {
        self.images.retain(|_, sample| sample.used);
        if self.images.capacity() > 2 * self.images.len().max(8) {
            self.images.shrink_to(self.images.len().max(8));
        }
        // Only CPU map storage here; texel residency is outside the Rust allocator.
        #[cfg(feature = "perf-monitor")]
        self.heap
            .set(self.images.capacity() * (size_of::<((u32, bool), Sample)>() + 1));
    }

    pub fn prepare<'a>(
        &mut self,
        images: &'a Images,
        owner: &str,
        bindings: &[Binding],
        device: &wgpu::Device,
    ) -> Option<[Option<Prepared<'a>>; MAX_BINDINGS]> {
        // A draw that will fall back must not upload a prefix of its bindings or
        // consume the frame's budget before finding a missing or oversized input.
        let mut prepared: [Option<Prepared<'a>>; MAX_BINDINGS] = Default::default();
        let mut total = self.frame_bytes;
        let max_side = MAX_SIDE.min(device.limits().max_texture_dimension_2d);
        for (i, binding) in bindings.iter().enumerate() {
            let Resource::Texture { image, data } = binding.resource else {
                continue;
            };
            // Recheck ownership even for resident textures. IDs are window-local.
            let (rgba, lease) = images.shader_rgba(owner, image)?;
            let [w, h] = rgba.size();
            if w == 0 || h == 0 || w > max_side || h > max_side {
                return None;
            }
            let len = w as usize * h as usize * 4;
            if len > MAX_IMAGE_BYTES {
                return None;
            }
            let key = (image, data);
            if !rgba.populated() {
                // Watch for the first same-size UpdateRgba, but admit no texels yet.
                self.images.insert(
                    key,
                    Sample {
                        used: true,
                        _lease: lease,
                        resident: None,
                    },
                );
                return None;
            }
            if !self.images.get(&key).is_some_and(|sample| sample.used)
                && !prepared[..i].iter().flatten().any(|item| item.key == key)
            {
                total += len;
                if total > MAX_FRAME_BYTES {
                    return None;
                }
            }
            prepared[i] = Some(Prepared {
                key,
                rgba,
                lease,
                len,
            });
        }
        Some(prepared)
    }

    pub fn resolve(
        &mut self,
        prepared: Prepared<'_>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        name: &str,
    ) -> Option<(u64, wgpu::TextureView)> {
        let Prepared {
            key,
            rgba,
            lease,
            len,
        } = prepared;
        let size @ [w, h] = rgba.size();
        let sample = self.images.entry(key).or_insert_with(|| Sample {
            used: false,
            _lease: lease,
            resident: None,
        });
        let version = rgba.version();
        if !sample
            .resident
            .as_ref()
            .is_some_and(|r| r.size == size && r.version == version)
        {
            let extent = wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            };
            let uploaded = rgba.with_bytes(|bytes| {
                if bytes.len() != len {
                    return None;
                }
                if !sample.resident.as_ref().is_some_and(|r| r.size == size) {
                    let view_id = self.next_view + 1;
                    sample.resident = Resident::allocate(device, extent, key.1, version, view_id);
                    self.next_view = view_id;
                }
                let r = sample.resident.as_mut()?;
                queue.write_texture(
                    wgpu::TexelCopyTextureInfo {
                        texture: &r.texture,
                        mip_level: 0,
                        origin: wgpu::Origin3d::ZERO,
                        aspect: wgpu::TextureAspect::All,
                    },
                    bytes,
                    wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(w * 4),
                        rows_per_image: Some(h),
                    },
                    extent,
                );
                r.version = version;
                if crate::flag("--plugin-shader-trace") {
                    eprintln!("ui.surface shader: texture {name} {len} bytes");
                }
                Some(())
            });
            if uploaded.flatten().is_none() {
                sample.resident = None;
            }
        }
        let r = sample.resident.as_ref()?;
        if !sample.used {
            sample.used = true;
            self.frame_bytes += len;
        }
        Some((r.view_id, r.view.clone()))
    }
}

impl Resident {
    fn allocate(
        device: &wgpu::Device,
        size: wgpu::Extent3d,
        data: bool,
        version: ShaderRgbaVersion,
        view_id: u64,
    ) -> Option<Self> {
        let ((texture, view), errors) = wgpu::health::with_error_scopes(device, || {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("ui.surface sampled image"),
                size,
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: if data {
                    wgpu::TextureFormat::Rgba8Unorm
                } else {
                    wgpu::TextureFormat::Rgba8UnormSrgb
                },
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            let view = texture.create_view(&Default::default());
            (texture, view)
        });
        if let Some(error) = errors.validation.or(errors.internal).or(errors.memory) {
            eprintln!("ui.surface shader texture: {error}");
            return None;
        }
        Some(Self {
            texture,
            view,
            size: [size.width, size.height],
            version,
            view_id,
        })
    }
}
