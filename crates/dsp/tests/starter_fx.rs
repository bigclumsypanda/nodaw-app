use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::fx;
use nodaw_dsp::plan::*;
use nodaw_dsp::traits::{EngineFactories, Instrument, InstrumentFactory, SplitEvent};

struct ToneInstrument {
    phase: f64,
    frequency: f32,
    amplitude: f32,
    active: bool,
}

impl Instrument for ToneInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() && events[cursor].frame <= index {
                match events[cursor].kind {
                    nodaw_dsp::traits::SplitEventKind::NoteOn { .. } => self.active = true,
                    nodaw_dsp::traits::SplitEventKind::NoteOff { .. } => self.active = false,
                    _ => {}
                }

                cursor += 1;
            }

            let value = if self.active {
                libm::sin(self.phase * core::f64::consts::TAU) as f32 * self.amplitude
            } else {
                0.0
            };

            self.phase += self.frequency as f64 / sample_rate as f64;

            if self.phase >= 1.0 {
                self.phase -= 1.0;
            }

            out[index * 2] = value;
            out[index * 2 + 1] = value;
        }
    }

    fn reset(&mut self) {
        self.phase = 0.0;
    }
}

struct ToneFactory;

impl InstrumentFactory for ToneFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != "testTone" {
            return nodaw_dsp::factories::DefaultInstrumentFactory::default()
                .create(plan, _sample_rate);
        }

        let frequency = plan
            .params
            .get("frequency")
            .and_then(serde_json::Value::as_f64)
            .unwrap_or(440.0) as f32;
        let amplitude = plan
            .params
            .get("amplitude")
            .and_then(serde_json::Value::as_f64)
            .unwrap_or(0.5) as f32;

        Ok(Box::new(ToneInstrument {
            phase: 0.0,
            frequency,
            amplitude,
            active: true,
        }))
    }
}

fn factories() -> EngineFactories {
    EngineFactories {
        instruments: Arc::new(ToneFactory),
        effects: EngineFactories::default().effects,
    }
}

fn tone_plan(frequency: f32, amplitude: f32, inserts: Vec<InsertPlan>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: INTERNAL_SAMPLE_RATE as u64 * 4,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "tone".into(),
            instrument: InstrumentPlan {
                kind: "testTone".into(),
                gain_db: 0.0,
                params: serde_json::json!({ "frequency": frequency, "amplitude": amplitude }),
            },
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts,
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: Vec::new(),
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "fx-test".into(),
    }
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::with_factories(plan, OutputMode::Export, factories()).expect("plan");
    let mut output = vec![0.0f32; frames * 2];
    engine.process(&mut output);

    output
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn window(output: &[f32], from: usize, to: usize) -> Vec<f32> {
    output[from * 2..to * 2]
        .iter()
        .step_by(2)
        .copied()
        .collect()
}

fn params<T: serde::Serialize>(value: &T) -> serde_json::Value {
    serde_json::to_value(value).expect("params")
}

fn gate(frame: u64, id: u64) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "tone".into(),
            id,
            pitch: 60,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    }
}

fn gate_off(frame: u64, id: u64) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: "tone".into(),
            id,
            pitch: 60,
        },
    }
}

#[test]
fn hpf_cuts_bass_and_passes_treble() {
    let bass = render(&tone_plan(100.0, 0.5, vec![]), 48_000);
    let bass_hpf = render(
        &tone_plan(
            100.0,
            0.5,
            vec![InsertPlan {
                kind: fx::HPF.into(),
                params: params(&fx::HpfParams {
                    cutoff_hz: 1_000.0,
                    resonance: 0.7,
                }),
            }],
        ),
        48_000,
    );
    let treble_hpf = render(
        &tone_plan(
            8_000.0,
            0.5,
            vec![InsertPlan {
                kind: fx::HPF.into(),
                params: params(&fx::HpfParams {
                    cutoff_hz: 1_000.0,
                    resonance: 0.7,
                }),
            }],
        ),
        48_000,
    );

    assert!(rms(&window(&bass_hpf, 1_000, 48_000)) < rms(&window(&bass, 1_000, 48_000)) * 0.2);
    assert!(rms(&window(&treble_hpf, 1_000, 48_000)) > 0.15);
}

#[test]
fn eq3_band_gains_are_audible() {
    let cut = render(
        &tone_plan(
            100.0,
            0.5,
            vec![InsertPlan {
                kind: fx::EQ3.into(),
                params: params(&fx::Eq3Params {
                    low_gain_db: -12.0,
                    low_hz: 120.0,
                    mid_gain_db: 0.0,
                    mid_hz: 1_000.0,
                    mid_q: 1.0,
                    high_gain_db: 0.0,
                    high_hz: 8_000.0,
                }),
            }],
        ),
        48_000,
    );
    let boost = render(
        &tone_plan(
            100.0,
            0.5,
            vec![InsertPlan {
                kind: fx::EQ3.into(),
                params: params(&fx::Eq3Params {
                    low_gain_db: 6.0,
                    low_hz: 120.0,
                    mid_gain_db: 0.0,
                    mid_hz: 1_000.0,
                    mid_q: 1.0,
                    high_gain_db: 0.0,
                    high_hz: 8_000.0,
                }),
            }],
        ),
        48_000,
    );

    assert!(rms(&window(&cut, 1_000, 48_000)) < 0.12);
    assert!(rms(&window(&boost, 1_000, 48_000)) > 0.3);
}

fn peq(bands: Vec<fx::PeqBand>) -> InsertPlan {
    InsertPlan {
        kind: fx::PEQ.into(),
        params: params(&fx::PeqParams { bands }),
    }
}

#[test]
fn peq_cuts_at_its_frequency_and_rejects_bad_bands() {
    let cut = fx::PeqBand {
        shape: fx::PeqShape::Peak,
        hz: 1_000.0,
        gain_db: -3.0,
        q: 1.0,
    };
    let level = |frequency: f32, inserts: Vec<InsertPlan>| {
        rms(&window(
            &render(&tone_plan(frequency, 0.5, inserts), 48_000),
            4_800,
            48_000,
        ))
    };
    let at_centre = 20.0 * (level(1_000.0, vec![peq(vec![cut])]) / level(1_000.0, vec![])).log10();
    let far = 20.0 * (level(125.0, vec![peq(vec![cut])]) / level(125.0, vec![])).log10();

    assert!((at_centre + 3.0).abs() < 0.3, "center {at_centre} dB");
    assert!(far.abs() < 0.3, "three octaves away {far} dB");

    let too_deep = tone_plan(
        440.0,
        0.5,
        vec![peq(vec![fx::PeqBand {
            gain_db: -30.0,
            ..cut
        }])],
    );

    assert!(Engine::with_factories(&too_deep, OutputMode::Export, factories()).is_err());
}

#[test]
fn peq_cuts_remove_the_lows_and_highs_beyond_them() {
    let cut = |shape: fx::PeqShape, hz: f32| fx::PeqBand {
        shape,
        hz,
        gain_db: 6.0,
        q: 0.71,
    };
    let change = |frequency: f32, band: fx::PeqBand| {
        let level = |inserts: Vec<InsertPlan>| {
            rms(&window(
                &render(&tone_plan(frequency, 0.5, inserts), 48_000),
                4_800,
                48_000,
            ))
        };

        20.0 * (level(vec![peq(vec![band])]) / level(vec![])).log10()
    };

    assert!(change(100.0, cut(fx::PeqShape::LowCut, 400.0)) < -20.0);
    assert!(change(4_000.0, cut(fx::PeqShape::LowCut, 400.0)).abs() < 0.5);
    assert!(change(8_000.0, cut(fx::PeqShape::HighCut, 2_000.0)) < -20.0);
    assert!(change(500.0, cut(fx::PeqShape::HighCut, 2_000.0)).abs() < 0.5);
}

fn channel_rms(output: &[f32], channel: usize) -> f32 {
    let samples: Vec<f32> = output
        .chunks_exact(2)
        .skip(9_600)
        .map(|frame| frame[channel])
        .collect();

    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

#[test]
fn stereo_image_monos_the_low_end_and_scales_the_side() {
    let image = |frequency: f32, mono_below_hz: Option<f32>, width: f32| {
        let mut plan = tone_plan(frequency, 0.5, vec![]);

        plan.tracks[0].pan = -1.0;
        plan.master.inserts.push(InsertPlan {
            kind: fx::STEREO_IMAGE.into(),
            params: params(&fx::StereoImageParams {
                mono_below_hz,
                width,
            }),
        });

        let output = render(&plan, 48_000);

        channel_rms(&output, 1) / channel_rms(&output, 0)
    };

    assert!(image(50.0, Some(120.0), 1.0) > 0.9, "the bass is centered");
    assert!(
        image(2_000.0, Some(120.0), 1.0) < 0.05,
        "the treble stays left"
    );
    assert!(
        (image(2_000.0, None, 0.0) - 1.0).abs() < 0.01,
        "width 0 is mono"
    );
}

#[test]
fn soft_clip_holds_its_ceiling_and_passes_quiet_audio() {
    let clip = || InsertPlan {
        kind: fx::SOFT_CLIP.into(),
        params: params(&fx::SoftClipParams {
            ceiling_db: -1.0,
            knee_db: 3.0,
        }),
    };
    let hot = render(&tone_plan(200.0, 2.0, vec![clip()]), 24_000);
    let quiet = render(&tone_plan(200.0, 0.1, vec![clip()]), 24_000);
    let dry = render(&tone_plan(200.0, 0.1, vec![]), 24_000);

    assert!(
        peak(&hot) <= 10.0f32.powf(-1.0 / 20.0) + 1.0e-6,
        "peak {}",
        peak(&hot)
    );
    assert_eq!(quiet, dry);
}

#[test]
fn compressor_reduces_loud_signals_and_keeps_quiet_ones() {
    let loud = tone_plan(440.0, 0.8, vec![]);
    let loud_compressed = tone_plan(
        440.0,
        0.8,
        vec![InsertPlan {
            kind: fx::COMPRESSOR.into(),
            params: params(&fx::CompressorParams {
                threshold_db: -20.0,
                ratio: 8.0,
                attack_ms: 5.0,
                release_ms: 100.0,
                knee_db: 3.0,
                makeup_db: 0.0,
                mix: 1.0,
                sidechain: None,
                metered: None,
            }),
        }],
    );
    let quiet = tone_plan(
        440.0,
        0.05,
        vec![InsertPlan {
            kind: fx::COMPRESSOR.into(),
            params: params(&fx::CompressorParams {
                threshold_db: -20.0,
                ratio: 8.0,
                attack_ms: 5.0,
                release_ms: 100.0,
                knee_db: 3.0,
                makeup_db: 0.0,
                mix: 1.0,
                sidechain: None,
                metered: None,
            }),
        }],
    );

    let dry = rms(&window(&render(&loud, 24_000), 4_800, 24_000));
    let compressed = rms(&window(&render(&loud_compressed, 24_000), 4_800, 24_000));
    let quiet_out = rms(&window(&render(&quiet, 24_000), 4_800, 24_000));

    assert!(
        compressed < dry * 0.5,
        "compressor did not reduce: {compressed} vs {dry}"
    );
    assert!(
        (quiet_out - 0.025).abs() < 0.006,
        "quiet signal was altered: {quiet_out}"
    );
}

#[test]
fn compressor_reports_its_gain_reduction_per_track() {
    let plan = tone_plan(
        440.0,
        0.8,
        vec![InsertPlan {
            kind: fx::COMPRESSOR.into(),
            params: params(&fx::CompressorParams {
                threshold_db: -20.0,
                ratio: 8.0,
                attack_ms: 5.0,
                release_ms: 100.0,
                knee_db: 3.0,
                makeup_db: 0.0,
                mix: 1.0,
                sidechain: None,
                metered: Some(true),
            }),
        }],
    );
    let mut engine = Engine::with_factories(&plan, OutputMode::Export, factories()).expect("plan");
    let mut output = vec![0.0f32; 9_600 * 2];

    engine.process(&mut output);

    let reduction = engine.take_gain_reduction()[0];

    assert!((8.0..20.0).contains(&reduction), "reduction {reduction} dB");
    assert_eq!(engine.take_gain_reduction()[0], 0.0);
}

#[test]
fn delay_repeats_at_the_configured_frames() {
    let mut plan = tone_plan(
        440.0,
        0.5,
        vec![InsertPlan {
            kind: fx::DELAY.into(),
            params: params(&fx::DelayFxParams {
                frames: 12_000,
                feedback: 0.4,
                mix: 0.5,
                damping: 0.2,
                ping_pong: false,
                ..Default::default()
            }),
        }],
    );
    plan.events = vec![gate(0, 1), gate_off(4_800, 1)];

    let output = render(&plan, 48_000);

    let echo = rms(&window(&output, 12_000, 16_800));
    let gap = rms(&window(&output, 8_000, 11_000));

    assert!(echo > 0.02, "delay echo missing: {echo}");
    assert!(gap < echo * 0.2, "dry gap leaked: {gap} vs {echo}");
}

#[test]
fn fx_factory_rejects_invalid_params() {
    let plan = tone_plan(
        440.0,
        0.5,
        vec![InsertPlan {
            kind: fx::REVERB.into(),
            params: params(&fx::ReverbParams {
                room: 5.0,
                ..fx::ReverbParams::default()
            }),
        }],
    );
    let Err(error) = Engine::with_factories(&plan, OutputMode::Export, factories()) else {
        panic!("reverb room 5 must be rejected");
    };

    assert!(error.to_string().contains("reverb.room"), "{error}");
}
