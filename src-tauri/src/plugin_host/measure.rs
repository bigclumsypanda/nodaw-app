use std::collections::BTreeMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use nodaw_dsp::analysis::stem::{measure, StemMetrics};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::{
    InstrumentPlan, MasterPlan, PlanEvent, PlanEventKind, RenderPlan, TempoMap, TrackPlan,
    INTERNAL_SAMPLE_RATE, PLAN_VERSION,
};
use nodaw_dsp::plugin::{ClapPluginParams, ClapPresetRef};
use nodaw_dsp::traits::EngineFactories;
use nodaw_dsp::{OfflineRenderOptions, OfflineRenderer};
use serde::{Deserialize, Serialize};

use super::factory::{wrap, Plugins};
use super::stream::Mode;

const SECOND: u64 = INTERNAL_SAMPLE_RATE as u64;
const AUDIBLE_DB: f32 = 1.0;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SoundSource {
    pub plugin_id: String,
    pub file: String,
    #[serde(default)]
    pub state_ref: Option<String>,
    #[serde(default)]
    pub origin: Option<ClapPresetRef>,
    #[serde(default)]
    pub params: BTreeMap<String, f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundDescriptors {
    pub lufs: Option<f32>,
    pub centroid_hz: Option<f32>,
    pub attack_ms: f32,
    pub sustain_db: f32,
    pub width: f32,
    pub noisiness: f32,
    pub crest_db: Option<f32>,
    pub tone_purity: f32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Probe {
    pub id: u32,
    pub min: f64,
    pub max: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub id: u32,
    pub difference_db: f32,
    pub audible: bool,
}

pub fn describe(
    plugins: &Plugins,
    source: &SoundSource,
    cancel: &AtomicBool,
) -> Result<SoundDescriptors, String> {
    let samples = render(plugins, source, cancel);

    forget_warm(plugins, source);

    let samples = samples?;
    let metrics = measure(&samples, INTERNAL_SAMPLE_RATE as f32);

    Ok(descriptors(&samples, &metrics))
}

pub fn audibility(
    plugins: &Plugins,
    source: &SoundSource,
    probes: &[Probe],
    cancel: &AtomicBool,
) -> Result<Vec<ProbeResult>, String> {
    let results = probes
        .iter()
        .map(|probe| {
            let at = |value: f64| {
                let mut moved = source.clone();

                moved.params.insert(probe.id.to_string(), value);

                render(plugins, &moved, cancel)
                    .map(|samples| measure(&samples, INTERNAL_SAMPLE_RATE as f32))
            };
            let low = at(probe.min)?;
            let high = at(probe.max)?;
            let difference_db = difference(&low, &high);

            Ok(ProbeResult {
                id: probe.id,
                difference_db,
                audible: difference_db >= AUDIBLE_DB,
            })
        })
        .collect();

    forget_warm(plugins, source);

    results
}

pub(super) fn forget_warm(plugins: &Plugins, source: &SoundSource) {
    if let Ok(params) = sound_params(source).and_then(|value| ClapPluginParams::parse(&value)) {
        plugins.hub.forget_warm(&params);
    }
}

pub(super) fn sound_params(source: &SoundSource) -> Result<serde_json::Value, String> {
    let mut params = serde_json::json!({
        "pluginId": source.plugin_id,
        "version": "",
        "file": source.file,
        "params": source.params,
        "node": "measure",
    });

    if let Some(state) = &source.state_ref {
        params["stateRef"] = serde_json::json!(state);
    }

    if let Some(origin) = &source.origin {
        params["preset"] = serde_json::to_value(origin).map_err(|error| error.to_string())?;
    }

    Ok(params)
}

fn render(
    plugins: &Plugins,
    source: &SoundSource,
    cancel: &AtomicBool,
) -> Result<Vec<f32>, String> {
    plugins
        .hub
        .render_modes
        .retrying(|| render_once(plugins, source, cancel))
}

fn render_once(
    plugins: &Plugins,
    source: &SoundSource,
    cancel: &AtomicBool,
) -> Result<Vec<f32>, String> {
    let params = sound_params(source)?;
    let note = |frame: u64, on: bool| PlanEvent {
        frame,
        kind: if on {
            PlanEventKind::NoteOn {
                track: "sound".into(),
                id: 1,
                pitch: 60,
                velocity: 100,
                articulation: None,
                glide: false,
            }
        } else {
            PlanEventKind::NoteOff {
                track: "sound".into(),
                id: 1,
                pitch: 60,
            }
        },
    };
    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "measure".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 2 * SECOND,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sound".into(),
            instrument: InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: vec![note(0, true), note(SECOND, false)],
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "measure".into(),
    };
    let factories = wrap(
        EngineFactories {
            instruments: Arc::new(DefaultInstrumentFactory::exporting(None)),
            effects: EngineFactories::default().effects,
        },
        plugins,
        Mode::Offline,
    );
    let mut renderer = OfflineRenderer::with_factories(
        &plan,
        OfflineRenderOptions {
            block_frames: 256,
            max_tail_seconds: 1.0,
        },
        factories,
    )
    .map_err(|error| error.to_string())?;

    renderer
        .render(cancel, &mut |_, _| {})
        .map_err(|error| error.to_string())
}

fn descriptors(samples: &[f32], metrics: &StemMetrics) -> SoundDescriptors {
    let window = (INTERNAL_SAMPLE_RATE / 100) as usize;
    let envelope: Vec<f32> = samples
        .chunks(window * 2)
        .map(|chunk| {
            chunk
                .chunks(2)
                .map(|frame| (frame[0].abs() + frame.get(1).map_or(0.0, |right| right.abs())) * 0.5)
                .fold(0.0, f32::max)
        })
        .collect();
    let peak = envelope.iter().copied().fold(0.0f32, f32::max);
    let start = envelope
        .iter()
        .position(|level| *level > peak * 0.01)
        .unwrap_or(0);
    let attack = envelope
        .iter()
        .skip(start)
        .position(|level| *level >= peak * 0.9)
        .unwrap_or(0);
    let held = envelope
        .get(85..95)
        .map_or(0.0, |slice| slice.iter().copied().fold(0.0f32, f32::max));
    let to_db = |value: f32| {
        if value > 0.0 {
            20.0 * value.log10()
        } else {
            -120.0
        }
    };

    SoundDescriptors {
        lufs: metrics.integrated_lufs,
        centroid_hz: metrics.centroid_hz,
        attack_ms: attack as f32 * 10.0,
        sustain_db: if peak > 0.0 {
            (to_db(held) - to_db(peak)).max(-120.0)
        } else {
            -120.0
        },
        width: metrics.width,
        noisiness: flatness(&metrics.bands_db),
        crest_db: metrics.crest_db,
        tone_purity: purity(&metrics.bands_db),
    }
}

fn purity(bands_db: &[f32]) -> f32 {
    let powers: Vec<f64> = bands_db
        .iter()
        .map(|band| {
            if *band > -100.0 {
                10f64.powf(f64::from(*band) / 10.0)
            } else {
                0.0
            }
        })
        .collect();
    let total: f64 = powers.iter().sum();

    if total <= 0.0 {
        return 0.0;
    }

    let strongest = powers
        .windows(2)
        .map(|pair| pair[0] + pair[1])
        .fold(powers.first().copied().unwrap_or(0.0), f64::max);

    (strongest / total) as f32
}

fn flatness(bands_db: &[f32]) -> f32 {
    let powers: Vec<f64> = bands_db
        .iter()
        .filter(|band| **band > -100.0)
        .map(|band| 10f64.powf(f64::from(*band) / 10.0))
        .collect();

    if powers.is_empty() {
        return 0.0;
    }

    let geometric =
        (powers.iter().map(|power| power.ln()).sum::<f64>() / powers.len() as f64).exp();
    let arithmetic = powers.iter().sum::<f64>() / powers.len() as f64;

    (geometric / arithmetic) as f32
}

fn difference(low: &StemMetrics, high: &StemMetrics) -> f32 {
    let level = match (low.integrated_lufs, high.integrated_lufs) {
        (Some(low), Some(high)) => (high - low).abs(),
        (None, None) => 0.0,
        _ => f32::INFINITY,
    };
    let offset = high.integrated_lufs.unwrap_or(0.0) - low.integrated_lufs.unwrap_or(0.0);
    let pairs: Vec<f32> = low
        .bands_db
        .iter()
        .zip(&high.bands_db)
        .filter(|(low, high)| **low > -80.0 || **high > -80.0)
        .map(|(low, high)| (high - low - offset).clamp(-40.0, 40.0))
        .collect();
    let shape = if pairs.is_empty() {
        0.0
    } else {
        (pairs.iter().map(|delta| delta * delta).sum::<f32>() / pairs.len() as f32).sqrt()
    };

    level.max(shape)
}
