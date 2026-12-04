use std::sync::Arc;

use nodaw_dsp::effects::TestEffectFactory;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::checksum;
use nodaw_dsp::traits::{
    Effect, EffectFactory, EngineFactories, Instrument, InstrumentFactory, SplitEvent,
    SplitEventKind,
};

struct DcInstrument {
    active: usize,
    value: f32,
}

impl Instrument for DcInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() {
                match events[cursor].kind {
                    SplitEventKind::NoteOn { .. } => self.active += 1,
                    SplitEventKind::NoteOff { .. } => {
                        self.active = self.active.saturating_sub(1);
                    }
                    _ => {}
                }

                cursor += 1;
            }

            let value = if self.active > 0 { self.value } else { 0.0 };

            out[index * 2] = value;
            out[index * 2 + 1] = value;
        }
    }

    fn reset(&mut self) {
        self.active = 0;
    }

    fn is_active(&self) -> bool {
        self.active > 0
    }
}

struct DcInstrumentFactory;

impl InstrumentFactory for DcInstrumentFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != "testDc" {
            let default = nodaw_dsp::instruments::TestInstrumentFactory;

            return default.create(plan, sample_rate);
        }

        Ok(Box::new(DcInstrument {
            active: 0,
            value: 0.25,
        }))
    }
}

struct GainEffect {
    gain: f32,
}

impl Effect for GainEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames * 2 {
            output[index] = input[index] * self.gain;
        }
    }

    fn reset(&mut self) {}
}

struct NaNInjector {
    fired: bool,
}

impl Effect for NaNInjector {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        let length = frames * 2;
        output[..length].copy_from_slice(&input[..length]);

        if !self.fired {
            if let Some(sample) = output.get_mut(0) {
                *sample = f32::NAN;
                self.fired = true;
            }
        }
    }

    fn reset(&mut self) {}
}

struct CustomEffectFactory;

impl EffectFactory for CustomEffectFactory {
    fn create(&self, plan: &InsertPlan, sample_rate: f32) -> Result<Box<dyn Effect>, String> {
        match plan.kind.as_str() {
            "testGain" => Ok(Box::new(GainEffect { gain: 0.5 })),
            "testNaN" => Ok(Box::new(NaNInjector { fired: false })),
            other => {
                let default = TestEffectFactory;

                default.create(
                    &InsertPlan {
                        kind: other.into(),
                        params: plan.params.clone(),
                    },
                    sample_rate,
                )
            }
        }
    }
}

fn factories() -> EngineFactories {
    EngineFactories {
        instruments: Arc::new(DcInstrumentFactory),
        effects: Arc::new(CustomEffectFactory),
    }
}

fn base_plan(kind: &str, inserts: Vec<InsertPlan>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 48_000,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "seam".into(),
            instrument: InstrumentPlan {
                kind: kind.into(),
                gain_db: 0.0,
                params: serde_json::Value::Null,
            },
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "main".into(),
            sends: Vec::new(),
            inserts,
        }],
        buses: vec![BusPlan {
            id: "main".into(),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            output: "master".into(),
            inserts: Vec::new(),
        }],
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: vec![PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                id: 0,
                track: "seam".into(),
                pitch: 60,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        }],
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "test-plan".into(),
    }
}

#[test]
fn test_only_instrument_and_effect_join_the_graph() {
    let plan = base_plan(
        "testDc",
        vec![InsertPlan {
            kind: "testGain".into(),
            params: serde_json::Value::Null,
        }],
    );
    let mut engine =
        Engine::with_factories(&plan, OutputMode::Export, factories()).expect("custom plan");
    let mut output = vec![0.0f32; 2_000];
    engine.process(&mut output);

    let peak = output
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    assert!(peak > 0.05, "custom instrument did not sound: peak {peak}");
    assert!(peak <= 0.07, "custom chain wrong level: peak {peak}");
}

#[test]
fn unknown_kinds_are_plan_errors() {
    let plan = base_plan("nonexistent", Vec::new());
    let error = match Engine::with_factories(&plan, OutputMode::Export, factories()) {
        Ok(_) => panic!("unknown kind must fail"),
        Err(error) => error.to_string(),
    };

    assert!(error.contains("nonexistent"), "{error}");
}

#[test]
fn nan_input_resets_the_delay_and_stays_finite() {
    let plan = base_plan(
        "testDc",
        vec![
            InsertPlan {
                kind: "testNaN".into(),
                params: serde_json::Value::Null,
            },
            nodaw_dsp::effects::test_delay_plan(64, 0.5, 0.6),
        ],
    );
    let mut engine =
        Engine::with_factories(&plan, OutputMode::Export, factories()).expect("custom plan");
    let mut output = vec![0.0f32; 48_000 * 2];
    engine.process(&mut output);

    for sample in &output {
        assert!(sample.is_finite(), "non-finite sample escaped the engine");
    }

    let diagnostics = engine.diagnostics();

    assert!(diagnostics
        .entries()
        .iter()
        .any(|entry| { entry.kind == nodaw_dsp::diagnostics::DiagnosticKind::NonFinite }));
}

#[test]
fn default_factories_still_render_the_fixture() {
    let plan = nodaw_dsp::testing::fixture_plan();
    let first = checksum(&nodaw_dsp::testing::render_frames(&plan, 24_000, 256));
    let second = checksum(&nodaw_dsp::testing::render_frames(&plan, 24_000, 256));

    assert_eq!(first, second);
}
