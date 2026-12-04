use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use serde_json::Value;

use super::conv::{Block, CHUNK};
use super::model::Model;
use super::AmpInfo;

pub const MAX_CAPTURE_BYTES: usize = 16 << 20;
const MAX_CACHED: usize = 32;
const SIZE_STEPS: f32 = 100.0;

pub(crate) struct Prototype {
    pub(crate) model: Model,
    pub(crate) info: AmpInfo,
    pub(crate) sample_rate: Option<f64>,
    pub(crate) rest: [f32; 2],
    pub(crate) measured_loudness: Option<f32>,
}

#[derive(Default)]
struct Store {
    files: HashMap<String, Arc<[u8]>>,
    cache: Vec<((String, u32), Arc<Prototype>)>,
}

impl Store {
    fn cache(&mut self, key: (String, u32), prototype: Arc<Prototype>) {
        self.cache.retain(|(cached, _)| *cached != key);

        if self.cache.len() >= MAX_CACHED {
            self.cache.remove(0);
        }

        self.cache.push((key, prototype));
    }
}

pub struct AmpLibrary;

impl AmpLibrary {
    pub fn register(path: &str, bytes: &[u8]) -> Result<AmpInfo, String> {
        let prototype = Arc::new(build(bytes, 1.0)?);
        let info = prototype.info.clone();
        let mut store = Self::store();
        store.cache.retain(|((cached, _), _)| cached != path);
        store.files.insert(path.to_string(), Arc::from(bytes));
        store.cache((path.to_string(), SIZE_STEPS as u32), prototype);
        Ok(info)
    }

    pub fn unregister(path: &str) -> bool {
        let mut store = Self::store();
        store.cache.retain(|((cached, _), _)| cached != path);
        store.files.remove(path).is_some()
    }

    pub fn is_registered(path: &str) -> bool {
        Self::store().files.contains_key(path)
    }

    pub(crate) fn prototype(path: &str, size: f32) -> Result<Arc<Prototype>, String> {
        let step = (size.clamp(0.0, 1.0) * SIZE_STEPS).round() as u32;
        let key = (path.to_string(), step);
        let bytes = {
            let store = Self::store();

            if let Some((_, prototype)) = store.cache.iter().find(|(cached, _)| *cached == key) {
                return Ok(prototype.clone());
            }

            store
                .files
                .get(path)
                .cloned()
                .ok_or_else(|| format!("amp capture `{path}` is not registered"))?
        };
        let prototype = Arc::new(build(&bytes, step as f32 / SIZE_STEPS)?);
        let mut store = Self::store();

        // A capture registered again meanwhile must not be shadowed by this parse.
        if store
            .files
            .get(path)
            .is_some_and(|current| Arc::ptr_eq(current, &bytes))
        {
            store.cache(key, prototype.clone());
        }

        Ok(prototype)
    }

    fn store() -> std::sync::MutexGuard<'static, Store> {
        static STORE: OnceLock<Mutex<Store>> = OnceLock::new();
        STORE
            .get_or_init(|| Mutex::new(Store::default()))
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub fn inspect(bytes: &[u8]) -> Result<AmpInfo, String> {
    let document = parse(bytes)?;
    let loaded = Model::load(&document, 1.0)?;
    Ok(AmpInfo::read(&document, &loaded))
}

fn parse(bytes: &[u8]) -> Result<Value, String> {
    if bytes.len() > MAX_CAPTURE_BYTES {
        return Err(format!(
            "amp captures are limited to {} MiB",
            MAX_CAPTURE_BYTES >> 20
        ));
    }

    serde_json::from_slice(bytes).map_err(|error| format!("not a NAM capture: {error}"))
}

pub(super) fn build(bytes: &[u8], size: f32) -> Result<Prototype, String> {
    let document = parse(bytes)?;
    let loaded = Model::load(&document, size)?;
    let info = AmpInfo::read(&document, &loaded);
    let mut model = loaded.model;
    prewarm(&mut model);

    let mut probe = model.clone();
    probe.process(&Block::new(probe.in_channels()), 1);
    let output = probe.output();
    let rest = [output.row(0)[0], output.row(output.rows() - 1)[0]];

    let measured_loudness = if info.loudness.is_none() {
        measure_loudness(&model, loaded.sample_rate.unwrap_or(48_000.0))
    } else {
        None
    };

    Ok(Prototype {
        model,
        info,
        sample_rate: loaded.sample_rate,
        rest,
        measured_loudness,
    })
}

fn measure_loudness(model: &Model, rate: f64) -> Option<f32> {
    const NOTES: [f64; 3] = [82.41, 110.0, 146.83];
    const NOTE_SECONDS: f64 = 0.5;

    let mut probe = model.clone();
    let frames = (rate * NOTE_SECONDS) as usize * NOTES.len();
    let mut input = Block::new(probe.in_channels());
    let mut energy = 0.0f64;
    let mut done = 0;

    while done < frames {
        let n = (frames - done).min(CHUNK);

        for row in 0..input.rows() {
            for (offset, sample) in input.row_mut(row)[..n].iter_mut().enumerate() {
                let frame = done + offset;
                let t = (frame as f64 / rate) % NOTE_SECONDS;
                let note = NOTES[(frame as f64 / rate / NOTE_SECONDS) as usize % NOTES.len()];
                let tone: f64 = (1..=6)
                    .map(|k| {
                        libm::sin(2.0 * core::f64::consts::PI * f64::from(k) * note * t)
                            / f64::from(k)
                    })
                    .sum();

                *sample = (0.18 * libm::exp(-3.0 * t) * tone) as f32;
            }
        }

        probe.process(&input, n);
        energy += probe.output().row(0)[..n]
            .iter()
            .map(|value| f64::from(*value) * f64::from(*value))
            .sum::<f64>();
        done += n;
    }

    let rms = libm::sqrt(energy / frames as f64);
    let loudness = 20.0 * libm::log10(rms);

    (loudness.is_finite() && loudness > -120.0).then_some(loudness as f32)
}

fn prewarm(model: &mut Model) {
    let silence = Block::new(model.in_channels());
    let mut remaining = model.prewarm_samples();

    while remaining > 0 {
        let n = remaining.min(CHUNK);
        model.process(&silence, n);
        remaining -= n;
    }
}
