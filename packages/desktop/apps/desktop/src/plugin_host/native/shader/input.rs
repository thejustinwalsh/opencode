//! Decode plugin input once, before it reaches the compositor. Only validated names
//! and integer counts go into the declarations, never the changing uniform values.
use rune::wgpu;
use rune_psychoscript::Data;
use std::fmt::Write;
use std::rc::Rc;

pub(super) const MAX_BINDINGS: usize = 8;

#[derive(PartialEq)]
pub(super) struct Input {
    pub owner: Rc<str>,
    pub source: Rc<str>,
    pub bindings: Vec<Binding>,
    pub animated: bool,
}

#[derive(PartialEq)]
pub(super) struct Binding {
    pub name: Box<str>,
    pub resource: Resource,
}

#[derive(Clone, Copy, PartialEq)]
pub(super) struct Sampler {
    pub filter: wgpu::FilterMode,
    pub address: wgpu::AddressMode,
}

pub(super) enum Resource {
    Uniform(Box<[f32]>),
    Texture { image: u32, data: bool },
    Sampler(Sampler),
}

impl PartialEq for Resource {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Uniform(a), Self::Uniform(b)) => {
                bytemuck::cast_slice::<_, u32>(a) == bytemuck::cast_slice::<_, u32>(b)
            }
            (Self::Texture { image: a, data: x }, Self::Texture { image: b, data: y }) => {
                a == b && x == y
            }
            (Self::Sampler(a), Self::Sampler(b)) => a == b,
            _ => false,
        }
    }
}

impl Input {
    pub fn decode(owner: Rc<str>, shader: &Data) -> Result<Self, String> {
        let source = shader
            .get("source")
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 16 * 1024)
            .ok_or("expected 1–16384 bytes of WGSL")?;
        let animated = match shader.get("animated") {
            Data::Bool(on) => *on,
            Data::Nil => false,
            _ => return Err("animated must be boolean".into()),
        };
        let list: &[Data] = match shader.get("bindings") {
            Data::List(list) if list.len() <= MAX_BINDINGS => list,
            Data::Nil => &[],
            _ => return Err("expected up to eight bindings".into()),
        };
        let mut bindings = Vec::<Binding>::with_capacity(list.len());
        let mut total = 0;
        let mut text = source.to_owned();
        for (i, item) in list.iter().enumerate() {
            let name = item.get("name").as_str().unwrap_or_default();
            if name.len() > 32
                || !name.starts_with(|c: char| c.is_ascii_alphabetic())
                || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
                || bindings.iter().any(|b| &*b.name == name)
            {
                return Err(format!("invalid or duplicate name for binding {i}"));
            }
            let (resource, declaration) = match item.get("type").as_str() {
                Some("vec4f") => {
                    let values = vectors(item, name, &mut total)?;
                    let count = values.len() / 4;
                    (
                        Resource::Uniform(values),
                        format!("var<uniform> {name}: array<vec4<f32>, {count}>"),
                    )
                }
                Some("texture2d") => {
                    let image = item
                        .get("image")
                        .as_f64()
                        .filter(|n| (1.0..=f64::from(u32::MAX)).contains(n) && n.fract() == 0.0)
                        .ok_or_else(|| format!("{name}: expected an ImageId"))?
                        as u32;
                    let data = match item.get("encoding").as_str() {
                        Some("data") => true,
                        Some("srgb") => false,
                        None if matches!(item.get("encoding"), Data::Nil) => false,
                        _ => return Err(format!("{name}: expected encoding srgb or data")),
                    };
                    (
                        Resource::Texture { image, data },
                        format!("var {name}: texture_2d<f32>"),
                    )
                }
                Some("sampler") => {
                    let filter = match item.get("filter").as_str() {
                        Some("nearest") => wgpu::FilterMode::Nearest,
                        Some("linear") => wgpu::FilterMode::Linear,
                        _ => return Err(format!("{name}: expected filter nearest or linear")),
                    };
                    let address = match item.get("addressMode").as_str() {
                        Some("clamp-to-edge") => wgpu::AddressMode::ClampToEdge,
                        Some("repeat") => wgpu::AddressMode::Repeat,
                        _ => {
                            return Err(format!(
                                "{name}: expected addressMode clamp-to-edge or repeat"
                            ));
                        }
                    };
                    (
                        Resource::Sampler(Sampler { filter, address }),
                        format!("var {name}: sampler"),
                    )
                }
                _ => return Err(format!("{name}: expected vec4f, texture2d or sampler")),
            };
            writeln!(text, "\n@group(0) @binding({}) {declaration};", i + 1).unwrap();
            bindings.push(Binding {
                name: name.into(),
                resource,
            });
        }
        Ok(Self {
            owner,
            source: text.into(),
            bindings,
            animated,
        })
    }

    #[cfg(feature = "perf-monitor")]
    pub fn estimated_bytes(&self) -> usize {
        size_of::<Self>()
            + self.source.len()
            + self.bindings.capacity() * size_of::<Binding>()
            + self
                .bindings
                .iter()
                .map(|b| {
                    b.name.len()
                        + match &b.resource {
                            Resource::Uniform(values) => size_of_val(&**values),
                            _ => 0,
                        }
                })
                .sum::<usize>()
    }
}

fn vectors(item: &Data, name: &str, total: &mut usize) -> Result<Box<[f32]>, String> {
    let count = item
        .get("count")
        .as_f64()
        .filter(|n| (1.0..=64.0).contains(n) && n.fract() == 0.0)
        .ok_or_else(|| format!("{name}: expected count 1..64"))? as usize;
    *total += count;
    if *total > 64 {
        return Err("bindings exceed 64 vectors".into());
    }
    let Data::List(raw) = item.get("values") else {
        return Err(format!("{name}: missing values"));
    };
    if raw.len() != count * 4 {
        return Err(format!("{name}: expected {} values", count * 4));
    }
    raw.iter()
        .map(|v| {
            v.as_f64()
                .map(|n| n as f32)
                .filter(|n| n.is_finite())
                .ok_or_else(|| format!("{name}: expected finite f32 values"))
        })
        .collect()
}
