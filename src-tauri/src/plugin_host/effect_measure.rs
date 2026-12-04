use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use nodaw_dsp::analysis::stem::{measure, StemMetrics};
use nodaw_dsp::drums::{drum_plan, DrumParams};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::{
    InsertPlan, InstrumentPlan, MasterPlan, PlanEvent, PlanEventKind, RenderPlan, TempoMap,
    TrackPlan, INTERNAL_SAMPLE_RATE, PLAN_VERSION,
};
use nodaw_dsp::plugin::CLAP_FX;
use nodaw_dsp::synth::osc::OscWaveform;
use nodaw_dsp::synth::{synth_plan, SynthParams};
use nodaw_dsp::traits::EngineFactories;
use nodaw_dsp::{OfflineRenderOptions, OfflineRenderer};
use serde::Serialize;

use super::factory::{wrap, Plugins};
use super::measure::{forget_warm, sound_params, SoundSource};
use super::stream::Mode;

const SECOND: u64 = INTERNAL_SAMPLE_RATE as u64;
const PLAYING: u64 = 2 * SECOND;
const LOUD: (u64, u64) = (SECOND / 10, 9 * SECOND / 10);
const SOFT: (u64, u64) = (SECOND + SECOND / 10, SECOND + 9 * SECOND / 10);
const SOFT_DB: f32 = -18.0;
const MIX_LENGTH: u64 = 4 * SECOND;
const TAIL: (u64, u64) = (PLAYING + SECOND / 2, PLAYING + 3 * SECOND / 2);
const TONE_LENGTH: u64 = SECOND;
const TONE_WINDOW: (u64, u64) = (SECOND / 5, 9 * SECOND / 10);
const TONE_PITCH: u8 = 59;
const FLOOR_DB: f32 = -100.0;
const CHORD: [u8; 4] = [48, 55, 60, 64];

static DRY: Mutex<Option<Arc<DryRenders>>> = Mutex::new(None);

struct DryRenders {
    mix: Vec<f32>,
    tone: Vec<f32>,
}

#[derive(Clone, Copy)]
enum Signal {
    Mix,
    Tone,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectDescriptors {
    pub level_db: Option<f32>,
    pub brightness_octaves: f32,
    pub compression_db: f32,
    pub crest_db: f32,
    pub width: f32,
    pub harmonics_db: f32,
    pub tail_db: f32,
}

pub fn describe_effect(
    plugins: &Plugins,
    source: &SoundSource,
    cancel: &AtomicBool,
) -> Result<EffectDescriptors, String> {
    let dry = dry(plugins, cancel)?;
    let wet = [Signal::Mix, Signal::Tone].map(|signal| {
        plugins
            .hub
            .render_modes
            .retrying(|| render(plugins, Some(source), signal, cancel))
    });

    forget_warm(plugins, source);

    let [mix, tone] = wet;

    Ok(compare(&dry, &mix?, &tone?))
}

fn dry(plugins: &Plugins, cancel: &AtomicBool) -> Result<Arc<DryRenders>, String> {
    if let Some(dry) = DRY.lock().expect("dry renders").as_ref() {
        return Ok(dry.clone());
    }

    let rendered = Arc::new(DryRenders {
        mix: render(plugins, None, Signal::Mix, cancel)?,
        tone: render(plugins, None, Signal::Tone, cancel)?,
    });

    *DRY.lock().expect("dry renders") = Some(rendered.clone());

    Ok(rendered)
}

fn compare(dry: &DryRenders, mix: &[f32], tone: &[f32]) -> EffectDescriptors {
    let body =
        |samples: &[f32]| measure(window(samples, (0, PLAYING)), INTERNAL_SAMPLE_RATE as f32);
    let (dry_metrics, wet_metrics): (StemMetrics, StemMetrics) = (body(&dry.mix), body(mix));
    let both = |dry: Option<f32>, wet: Option<f32>| dry.zip(wet).map(|(dry, wet)| wet - dry);

    EffectDescriptors {
        level_db: both(dry_metrics.integrated_lufs, wet_metrics.integrated_lufs),
        brightness_octaves: dry_metrics
            .centroid_hz
            .zip(wet_metrics.centroid_hz)
            .filter(|(dry, wet)| *dry > 0.0 && *wet > 0.0)
            .map_or(0.0, |(dry, wet)| (wet / dry).log2()),
        compression_db: compression(&dry.mix, mix),
        crest_db: both(dry_metrics.crest_db, wet_metrics.crest_db).unwrap_or(0.0),
        width: wet_metrics.width - dry_metrics.width,
        harmonics_db: harmonics(&level_matched(tone, &dry.tone)) - harmonics(&dry.tone),
        tail_db: tail(mix) - tail(&dry.mix),
    }
}

fn level_matched(samples: &[f32], reference: &[f32]) -> Vec<f32> {
    let (level, wanted) = (
        rms(window(samples, TONE_WINDOW)),
        rms(window(reference, TONE_WINDOW)),
    );
    let gain = if level > 0.0 { wanted / level } else { 1.0 };

    samples.iter().map(|sample| sample * gain).collect()
}

fn harmonics(samples: &[f32]) -> f32 {
    let bands = measure(window(samples, TONE_WINDOW), INTERNAL_SAMPLE_RATE as f32).bands_db;
    let Some(fundamental) = bands
        .iter()
        .enumerate()
        .max_by(|left, right| left.1.total_cmp(right.1))
        .map(|(index, _)| index)
    else {
        return FLOOR_DB;
    };
    let (mut inside, mut outside) = (0.0f64, 0.0f64);

    for (index, band) in bands.iter().enumerate() {
        let power = 10f64.powf(f64::from(*band) / 10.0);

        if index.abs_diff(fundamental) <= 1 {
            inside += power;
        } else {
            outside += power;
        }
    }

    if inside <= 0.0 || outside <= 0.0 {
        return FLOOR_DB;
    }

    ((10.0 * (outside / inside).log10()) as f32).max(FLOOR_DB)
}

fn compression(dry: &[f32], wet: &[f32]) -> f32 {
    let change =
        |span: (u64, u64)| decibels(rms(window(wet, span))) - decibels(rms(window(dry, span)));

    change(SOFT) - change(LOUD)
}

fn decibels(level: f32) -> f32 {
    if level > 0.0 {
        (20.0 * level.log10()).max(FLOOR_DB)
    } else {
        FLOOR_DB
    }
}

fn tail(samples: &[f32]) -> f32 {
    let body = rms(window(samples, LOUD));
    let tail = rms(window(samples, TAIL));

    if body <= 0.0 || tail <= 0.0 {
        return FLOOR_DB;
    }

    (20.0 * (tail / body).log10()).max(FLOOR_DB)
}

fn window(samples: &[f32], (from, to): (u64, u64)) -> &[f32] {
    let end = (to as usize * 2).min(samples.len());
    let start = (from as usize * 2).min(end);

    &samples[start..end]
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    (samples
        .iter()
        .map(|sample| f64::from(*sample) * f64::from(*sample))
        .sum::<f64>()
        / samples.len() as f64)
        .sqrt() as f32
}

fn render(
    plugins: &Plugins,
    effect: Option<&SoundSource>,
    signal: Signal,
    cancel: &AtomicBool,
) -> Result<Vec<f32>, String> {
    let inserts = match effect {
        Some(source) => vec![InsertPlan {
            kind: CLAP_FX.into(),
            params: sound_params(source)?,
        }],
        None => Vec::new(),
    };
    let (tracks, events, duration_frames) = match signal {
        Signal::Mix => (
            vec![
                track("drums", drum_plan(drum_sound(), 0.0)),
                track("chord", synth_plan(chord_sound(), -14.0)),
                track("soft-drums", drum_plan(drum_sound(), SOFT_DB)),
                track("soft-chord", synth_plan(chord_sound(), -14.0 + SOFT_DB)),
            ],
            mix_events(),
            MIX_LENGTH,
        ),
        Signal::Tone => (
            vec![track("tone", synth_plan(sine_sound(), -12.0))],
            Notes::default()
                .note("tone", TONE_PITCH, 0, TONE_LENGTH)
                .events(),
            TONE_LENGTH,
        ),
    };
    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "measure-effect".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks,
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts,
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "measure-effect".into(),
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
            max_tail_seconds: 0.0,
        },
        factories,
    )
    .map_err(|error| error.to_string())?;

    renderer
        .render(cancel, &mut |_, _| {})
        .map_err(|error| error.to_string())
}

fn drum_sound() -> DrumParams {
    let mut kit = DrumParams::default();

    kit.kick.decay_s = 0.12;
    kit.snare.decay_s = 0.1;

    kit
}

fn chord_sound() -> SynthParams {
    let mut sound = SynthParams::default();

    sound.amp_env.release_s = 0.05;

    sound
}

fn track(id: &str, instrument: InstrumentPlan) -> TrackPlan {
    TrackPlan {
        id: id.into(),
        instrument,
        gain_db: 0.0,
        pan: 0.0,
        mute: false,
        solo: false,
        bus: "master".into(),
        sends: Vec::new(),
        inserts: Vec::new(),
    }
}

fn sine_sound() -> SynthParams {
    let mut sound = SynthParams::default();

    sound.osc1.waveform = OscWaveform::Sine;
    sound.filter.cutoff_hz = 18_000.0;
    sound.filter.env_amount = 0.0;
    sound.amp_env.attack_s = 0.02;
    sound.amp_env.sustain = 1.0;

    sound
}

fn mix_events() -> Vec<PlanEvent> {
    let beat = SECOND / 2;
    let mut notes = Notes::default();

    for (prefix, start) in [("", 0), ("soft-", SECOND)] {
        let (drums, chord) = (format!("{prefix}drums"), format!("{prefix}chord"));

        for pitch in CHORD {
            notes = notes.note(&chord, pitch, start, start + SECOND);
        }

        for index in 0..2 {
            let at = start + index * beat;

            notes = notes.note(&drums, if index == 0 { 36 } else { 38 }, at, at + beat / 2);
        }

        for index in 0..4 {
            let at = start + index * beat / 2;

            notes = notes.note(&drums, 42, at, at + beat / 4);
        }
    }

    notes.events()
}

#[derive(Default)]
struct Notes {
    events: Vec<PlanEvent>,
}

impl Notes {
    fn note(mut self, track: &str, pitch: u8, on: u64, off: u64) -> Self {
        let id = self.events.len() as u64 / 2 + 1;

        self.events.push(PlanEvent {
            frame: on,
            kind: PlanEventKind::NoteOn {
                track: track.into(),
                id,
                pitch,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        });
        self.events.push(PlanEvent {
            frame: off,
            kind: PlanEventKind::NoteOff {
                track: track.into(),
                id,
                pitch,
            },
        });

        self
    }

    fn events(mut self) -> Vec<PlanEvent> {
        self.events.sort_by_key(|event| event.frame);

        self.events
    }
}
