//! Sampled shader inputs use original RGBA bytes, never decoded or atlased pixels.
use super::{ByteEncoding, Images, Load};
use rune::Pixels;
use std::sync::Arc;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ShaderRgbaVersion {
    Static,
    Surface((u64, u64)),
}

pub enum ShaderRgba<'a> {
    Static { size: [u32; 2], bytes: &'a [u8] },
    Surface { size: [u32; 2], pixels: &'a Pixels },
}

impl ShaderRgba<'_> {
    pub fn populated(&self) -> bool {
        match self {
            Self::Static { .. } => true,
            Self::Surface {
                size: [w, h],
                pixels,
            } => pixels.size() == (*w, *h),
        }
    }

    pub fn size(&self) -> [u32; 2] {
        match self {
            Self::Static { size, .. } | Self::Surface { size, .. } => *size,
        }
    }

    pub fn version(&self) -> ShaderRgbaVersion {
        match self {
            Self::Static { .. } => ShaderRgbaVersion::Static,
            Self::Surface { pixels, .. } => ShaderRgbaVersion::Surface(pixels.signature()),
        }
    }

    pub fn with_bytes<R>(&self, f: impl FnOnce(&[u8]) -> R) -> Option<R> {
        match self {
            Self::Static { bytes, .. } => Some(f(bytes)),
            Self::Surface { size, pixels } => {
                // No to_rgba(): that could convert decoded pixels and lose packed data.
                pixels.with_rgba(|w, h, bytes| ([w, h] == *size).then(|| f(bytes)))?
            }
        }
    }
}

impl Images {
    /// Read only plugin-owned raw RGBA. A weak lease lets same-size streaming updates and
    /// release wake the window even when the image is used solely by a non-animated shader.
    pub fn shader_rgba(&self, plugin: &str, id: u32) -> Option<(ShaderRgba<'_>, Arc<()>)> {
        let entry = self.map.get(&id)?;
        if entry.plugin != plugin || entry.encoding != ByteEncoding::RawOrSurface {
            return None;
        }
        let rgba = match &entry.load {
            Load::Loaded { size, bytes, .. } => ShaderRgba::Static { size: *size, bytes },
            Load::Surface { size, pixels, .. } => ShaderRgba::Surface {
                size: *size,
                pixels,
            },
            _ => return None,
        };
        let mut weak = entry.shader_lease.borrow_mut();
        let lease = weak.upgrade().unwrap_or_else(|| {
            let lease = Arc::new(());
            *weak = Arc::downgrade(&lease);
            lease
        });
        Some((rgba, lease))
    }
}
