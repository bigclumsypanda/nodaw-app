#![cfg(not(feature = "native-fx"))]

use nodaw_dsp::diagnostics::DiagnosticKind;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::fx::airwindows::ALGORITHMS;
use nodaw_dsp::fx::reverb_spaces::SpaceEngine;
use nodaw_dsp::fx::{ReverbParams, ReverbSpace, AIRWINDOWS, REVERB};
use nodaw_dsp::plan::InsertPlan;

#[test]
fn every_curated_algorithm_plays_a_stand_in_and_is_reported() {
    for algorithm in &ALGORITHMS {
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.tracks[0].inserts.push(InsertPlan {
            kind: AIRWINDOWS.into(),
            params: serde_json::json!({ "algorithm": algorithm.name }),
        });

        let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan with a stand-in");
        let mut output = vec![0.0f32; 512 * 2];

        engine.process(&mut output);

        assert!(output.iter().all(|sample| sample.is_finite()));
        assert!(
            engine
                .diagnostics()
                .entries()
                .iter()
                .any(|entry| entry.kind == DiagnosticKind::EffectSubstituted
                    && entry.track == Some(0)),
            "{} was not reported",
            algorithm.name
        );
    }
}

#[test]
fn native_reverb_spaces_play_the_fdn_and_are_reported() {
    for space in ReverbSpace::ALL {
        let native = matches!(
            space.design().engine,
            SpaceEngine::Cloud(_) | SpaceEngine::Airwindows(_)
        );
        let mut plan = nodaw_dsp::testing::fixture_plan();
        let params = ReverbParams {
            space,
            ..ReverbParams::default()
        };

        plan.tracks[0].inserts.push(InsertPlan {
            kind: REVERB.into(),
            params: serde_json::to_value(params).expect("params"),
        });

        let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan with a reverb space");
        let mut output = vec![0.0f32; 512 * 2];

        engine.process(&mut output);

        let reported =
            engine.diagnostics().entries().iter().any(|entry| {
                entry.kind == DiagnosticKind::EffectSubstituted && entry.track == Some(0)
            });

        assert!(output.iter().all(|sample| sample.is_finite()));
        assert_eq!(
            reported,
            native,
            "{}: substitution reported {reported}",
            space.name()
        );
    }
}

#[test]
fn the_resonator_plays_a_plaits_model_and_is_reported() {
    use nodaw_dsp::plan::{PlanEvent, PlanEventKind};
    use nodaw_dsp::rings::{rings_plan, RingsModel, RingsParams};

    for model in [
        RingsModel::Modal,
        RingsModel::Sympathetic,
        RingsModel::String,
        RingsModel::Fm,
    ] {
        let mut plan = nodaw_dsp::testing::fixture_plan();
        let track = plan.tracks[0].id.clone();

        plan.tracks[0].instrument = rings_plan(
            RingsParams {
                model,
                ..RingsParams::default()
            },
            0.0,
        );
        plan.events = vec![PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track,
                id: 1,
                pitch: 60,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        }];

        let mut engine =
            Engine::new(&plan, OutputMode::Export).expect("plan with a stand-in resonator");
        let mut output = vec![0.0f32; 4_800 * 2];

        engine.process(&mut output);

        assert!(output.iter().all(|sample| sample.is_finite()));
        assert!(
            output.iter().any(|sample| sample.abs() > 1.0e-3),
            "{model:?}: the stand-in is silent"
        );
        assert!(
            engine
                .diagnostics()
                .entries()
                .iter()
                .any(|entry| entry.kind == DiagnosticKind::InstrumentSubstituted
                    && entry.track == Some(0)),
            "{model:?} was not reported"
        );
    }
}

#[test]
fn the_modal_voice_and_the_granular_effect_play_stand_ins_and_are_reported() {
    use nodaw_dsp::elements::{elements_plan, ElementsParams};
    use nodaw_dsp::fx::{GranularParams, GRANULAR};
    use nodaw_dsp::plan::{PlanEvent, PlanEventKind};

    let mut plan = nodaw_dsp::testing::fixture_plan();
    let track = plan.tracks[0].id.clone();

    plan.tracks[0].instrument = elements_plan(ElementsParams::default(), 0.0);
    plan.tracks[0].inserts.push(InsertPlan {
        kind: GRANULAR.into(),
        params: serde_json::to_value(GranularParams::default()).expect("params"),
    });
    plan.events = vec![PlanEvent {
        frame: 0,
        kind: PlanEventKind::NoteOn {
            track,
            id: 1,
            pitch: 60,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    }];

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan with stand-ins");
    let mut output = vec![0.0f32; 4_800 * 2];

    engine.process(&mut output);

    let kinds: Vec<DiagnosticKind> = engine
        .diagnostics()
        .entries()
        .iter()
        .filter(|entry| entry.track == Some(0))
        .map(|entry| entry.kind)
        .collect();

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(
        output.iter().any(|sample| sample.abs() > 1.0e-3),
        "the stand-ins are silent"
    );
    assert!(
        kinds.contains(&DiagnosticKind::InstrumentSubstituted)
            && kinds.contains(&DiagnosticKind::EffectSubstituted),
        "{kinds:?}"
    );
}
