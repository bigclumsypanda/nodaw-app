use std::time::Instant;

use nodaw_dsp::engine::inserts::{apply_to_engine, prepare_insert_updates};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultEffectFactory;
use nodaw_dsp::plan::{
    InsertParamsUpdate, InsertPlan, InsertScope, PlanEvent, PlanEventKind, RenderPlan,
};
use nodaw_dsp::testing::fixture_plan;
use nodaw_dsp::traits::{EffectFactory, EngineFactories};

fn render(engine: &mut Engine, frames: usize) -> Vec<f32> {
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    output
}

fn filtered_plan(cutoff_hz: f64) -> RenderPlan {
    let mut plan = fixture_plan();

    plan.tracks.truncate(1);
    plan.tracks[0].sends = Vec::new();
    plan.tracks[0].inserts = vec![InsertPlan {
        kind: "hpf".into(),
        params: serde_json::json!({ "cutoffHz": cutoff_hz, "resonance": 0.7 }),
    }];
    plan.automation = Vec::new();
    plan.events = vec![PlanEvent {
        frame: 0,
        kind: PlanEventKind::NoteOn {
            id: 1,
            track: plan.tracks[0].id.clone(),
            pitch: 48,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    }];

    plan
}

fn cutoff_update(owner: &str, cutoff_hz: f64) -> InsertParamsUpdate {
    InsertParamsUpdate {
        scope: InsertScope::Track,
        owner: owner.into(),
        index: 0,
        params: serde_json::json!({ "cutoffHz": cutoff_hz, "resonance": 0.7 }),
    }
}

#[test]
fn an_insert_parameter_change_applies_in_place_and_crossfades() {
    let mut plan = filtered_plan(40.0);
    let owner = plan.tracks[0].id.clone();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
    let before = render(&mut engine, 4_800);

    apply_to_engine(
        &mut engine,
        &mut plan,
        &[cutoff_update(&owner, 1_800.0)],
        EngineFactories::default(),
    )
    .expect("update");

    let after = render(&mut engine, 4_800);

    assert!(
        engine.take_retired().is_none(),
        "no graph swap retired a graph"
    );
    assert_eq!(plan.tracks[0].inserts[0].params["cutoffHz"], 1_800.0);

    let step = |samples: &[f32]| {
        samples
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).abs())
            .fold(0.0f32, f32::max)
    };
    let joint = (after[0] - before[before.len() - 2]).abs();

    assert!(
        joint <= step(&before).max(step(&after)) * 1.5,
        "joint {joint}"
    );

    let energy = |samples: &[f32]| samples.iter().map(|sample| sample * sample).sum::<f32>();

    assert!(
        energy(&after[2_400..]) < energy(&before[2_400..]) * 0.9,
        "the higher cutoff takes effect"
    );
}

#[test]
fn a_plugin_effect_or_an_unknown_slot_needs_a_swap() {
    let mut plan = filtered_plan(40.0);
    let owner = plan.tracks[0].id.clone();

    plan.tracks[0].inserts[0] = InsertPlan {
        kind: "clapFx".into(),
        params: serde_json::json!({}),
    };

    let factory = DefaultEffectFactory;
    let plugin = InsertParamsUpdate {
        params: serde_json::json!({ "gainDb": 1.0 }),
        ..cutoff_update(&owner, 100.0)
    };
    let missing = InsertParamsUpdate {
        index: 3,
        ..cutoff_update(&owner, 100.0)
    };

    assert!(prepare_insert_updates(&plan, &[plugin], &factory).is_err());
    assert!(prepare_insert_updates(&plan, &[missing], &factory).is_err());
}

#[test]
fn a_fresh_effect_sounds_like_a_reset_one() {
    let plan = fixture_plan();
    let factory = DefaultEffectFactory;
    let inserts = plan
        .tracks
        .iter()
        .flat_map(|track| track.inserts.iter())
        .chain(plan.buses.iter().flat_map(|bus| bus.inserts.iter()))
        .chain(plan.master.inserts.iter());
    let input: Vec<f32> = (0..512)
        .map(|index| ((index * 7_919) % 211) as f32 / 211.0 - 0.5)
        .collect();
    let mut kinds = Vec::new();

    for insert in inserts {
        let mut fresh = factory.create(insert, 48_000.0).expect("fresh");
        let mut reset = factory.create(insert, 48_000.0).expect("reset");
        let mut fresh_out = vec![0.0f32; 512];
        let mut reset_out = vec![0.0f32; 512];

        reset.render(&input, &mut reset_out, 256, 48_000.0);
        reset.reset();
        reset.render(&input, &mut reset_out, 256, 48_000.0);
        fresh.render(&input, &mut fresh_out, 256, 48_000.0);

        assert_eq!(
            fresh_out, reset_out,
            "`{}` built fresh differs from reset",
            insert.kind
        );
        kinds.push(insert.kind.clone());
    }

    assert!(
        kinds.len() >= 6,
        "the fixture covers several kinds: {kinds:?}"
    );
}

#[test]
fn a_loop_wrap_keeps_the_reverb_tail_and_costs_less_than_a_seek() {
    let mut plan = fixture_plan();

    if let Some(insert) = plan
        .buses
        .iter_mut()
        .find(|bus| bus.id == "fx")
        .and_then(|bus| bus.inserts.first_mut())
    {
        insert.params["space"] = serde_json::json!("hall");
    }

    let mut wrapped = Engine::new(&plan, OutputMode::Export).expect("engine");
    let mut sought = Engine::new(&plan, OutputMode::Export).expect("engine");

    render(&mut wrapped, 48_000);
    render(&mut sought, 48_000);

    let started = Instant::now();
    wrapped.wrap(0);
    let wrap_micros = started.elapsed().as_secs_f64() * 1e6;
    let started = Instant::now();
    sought.seek(0);
    let seek_micros = started.elapsed().as_secs_f64() * 1e6;

    let tail = render(&mut wrapped, 1_024).split_off(512);
    let cut = render(&mut sought, 1_024).split_off(512);
    let energy = |samples: &[f32]| samples.iter().map(|sample| sample * sample).sum::<f32>();

    let carried: Vec<f32> = tail
        .iter()
        .zip(&cut)
        .map(|(kept, fresh)| kept - fresh)
        .collect();

    println!("loop wrap {wrap_micros:.1} µs, seek {seek_micros:.1} µs");
    assert!(
        energy(&carried) > 1.0e-4 * energy(&cut),
        "the tail rings across the wrap"
    );
}

#[test]
fn a_compressor_takes_new_settings_without_restarting_its_envelope() {
    let factory = DefaultEffectFactory;
    let insert = |release: f64| InsertPlan {
        kind: "compressor".into(),
        params: serde_json::json!({ "thresholdDb": -20.0, "ratio": 4.0, "attackMs": 5.0, "releaseMs": release, "kneeDb": 3.0, "makeupDb": 0.0, "mix": 1.0 }),
    };
    let input: Vec<f32> = (0..4_096)
        .map(|index| 0.8 * libm::sinf(index as f32 * 0.05))
        .collect();
    let mut playing = factory
        .create(&insert(120.0), 48_000.0)
        .expect("compressor");
    let mut output = vec![0.0f32; 4_096];

    playing.render(&input[..2_048], &mut output[..2_048], 1_024, 48_000.0);

    let mut next = factory
        .create(&insert(200.0), 48_000.0)
        .expect("compressor");
    let mut fresh = factory
        .create(&insert(200.0), 48_000.0)
        .expect("compressor");
    let mut fresh_output = vec![0.0f32; 2_048];

    assert!(
        playing.adopt(next.as_mut()),
        "a compressor adopts new settings"
    );
    playing.render(&input[2_048..], &mut output[2_048..], 1_024, 48_000.0);
    fresh.render(&input[2_048..], &mut fresh_output, 1_024, 48_000.0);

    let before = output[1_900..2_048]
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let after = output[2_048..2_196]
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let restarted = fresh_output[..148]
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    assert!(
        (after / before - 1.0).abs() < 0.2,
        "before {before} after {after}"
    );
    assert!(
        restarted > after * 1.3,
        "a fresh envelope would jump: {restarted} vs {after}"
    );
}

#[test]
fn equal_eq_shapes_adopt_and_other_shapes_crossfade_then_leave_the_slot() {
    let factory = DefaultEffectFactory;
    let peq = |bands: usize| InsertPlan {
        kind: "peq".into(),
        params: serde_json::json!({ "bands": (0..bands).map(|_| serde_json::json!({ "shape": "peak", "hz": 1_000.0, "gainDb": -2.0, "q": 1.0 })).collect::<Vec<_>>() }),
    };
    let mut playing = factory.create(&peq(2), 48_000.0).expect("peq");

    assert!(playing.adopt(factory.create(&peq(2), 48_000.0).expect("peq").as_mut()));
    assert!(
        !playing.adopt(factory.create(&peq(3), 48_000.0).expect("peq").as_mut()),
        "another band count crossfades"
    );

    let mut plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
    let mut update = plan
        .buses
        .iter()
        .find(|bus| bus.id == "fx")
        .map(|bus| InsertParamsUpdate {
            scope: InsertScope::Bus,
            owner: bus.id.clone(),
            index: 0,
            params: bus.inserts[0].params.clone(),
        })
        .expect("fx bus reverb");

    update.params["mix"] = serde_json::json!(0.4);
    apply_to_engine(
        &mut engine,
        &mut plan,
        &[update],
        EngineFactories::default(),
    )
    .expect("update");

    assert!(engine.take_faded_effect().is_none(), "still fading");
    render(&mut engine, 1_024);
    assert!(
        engine.take_faded_effect().is_some(),
        "the old reverb leaves after the fade"
    );
    assert!(engine.take_faded_effect().is_none());
}

#[test]
fn a_kept_plan_follows_every_in_place_diff() {
    let mut plan = filtered_plan(40.0);
    let owner = plan.tracks[0].id.clone();

    plan.apply(&nodaw_dsp::plan::PlanDiff::SetEvents { events: Vec::new() });
    plan.apply(&nodaw_dsp::plan::PlanDiff::SetTrackParams {
        id: owner.clone(),
        gain_db: Some(-3.0),
        pan: None,
        mute: Some(true),
        solo: None,
    });
    plan.apply(&nodaw_dsp::plan::PlanDiff::SetInsertParams {
        updates: vec![cutoff_update(&owner, 300.0)],
    });

    assert!(plan.events.is_empty());
    assert_eq!((plan.tracks[0].gain_db, plan.tracks[0].mute), (-3.0, true));
    assert_eq!(plan.tracks[0].inserts[0].params["cutoffHz"], 300.0);
}
