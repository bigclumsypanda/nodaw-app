use assert_no_alloc::AllocDisabler;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::testing::fixture_plan;

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

#[test]
fn process_does_not_allocate() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut buffer = vec![0.0f32; 512 * 2];

    assert_no_alloc::assert_no_alloc(|| {
        for _ in 0..512 {
            engine.process(&mut buffer);
        }
    });
}

#[test]
fn swap_does_not_allocate_on_the_audio_thread() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let prepared = Engine::prepare(&plan, OutputMode::Export).expect("prepare");
    let reclaimed = assert_no_alloc::assert_no_alloc(|| engine.swap(prepared, 0));
    drop(reclaimed);
}

#[test]
fn prepared_diffs_apply_without_allocating() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let parameter = nodaw_dsp::plan::PlanDiff::SetTrackParams {
        id: "pad".into(),
        gain_db: Some(-9.0),
        pan: None,
        mute: None,
        solo: None,
    };
    let events = nodaw_dsp::plan::PlanDiff::SetEvents {
        events: vec![nodaw_dsp::plan::PlanEvent {
            frame: 48_000,
            kind: nodaw_dsp::plan::PlanEventKind::NoteOn {
                id: 0,
                track: "lead".into(),
                pitch: 76,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        }],
    };
    let prepared_parameter = engine.prepare_diff(&parameter).expect("prepare params");
    let prepared_events = engine.prepare_diff(&events).expect("prepare events");
    let reclaimed = assert_no_alloc::assert_no_alloc(|| {
        let first = engine.apply_prepared(prepared_parameter);
        let second = engine.apply_prepared(prepared_events);
        (first, second)
    });

    drop(reclaimed);
}

#[test]
fn seek_alone_does_not_allocate() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    assert_no_alloc::assert_no_alloc(|| {
        engine.seek(24_000);
    });
}

#[test]
fn diff_alone_does_not_allocate() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");

    // Only parameter diffs are allocation-free; event/automation diffs allocate, so they go through the queue between blocks.
    let diff = nodaw_dsp::plan::PlanDiff::SetTrackParams {
        id: "pad".into(),
        gain_db: Some(-9.0),
        pan: None,
        mute: None,
        solo: None,
    };
    let reclaimed = assert_no_alloc::assert_no_alloc(|| engine.apply_diff(&diff).expect("diff"));

    drop(reclaimed);
}

#[test]
fn insert_updates_wraps_and_track_costs_do_not_allocate() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let (scope, owner, index, insert) = plan
        .buses
        .iter()
        .find_map(|bus| {
            bus.inserts.first().map(|insert| {
                (
                    nodaw_dsp::plan::InsertScope::Bus,
                    bus.id.clone(),
                    0u32,
                    insert.clone(),
                )
            })
        })
        .expect("a bus insert");
    let update = nodaw_dsp::plan::InsertParamsUpdate {
        scope,
        owner,
        index,
        params: insert.params.clone(),
    };
    let mut changed = update.clone();

    if let Some(object) = changed.params.as_object_mut() {
        object.insert("mix".into(), serde_json::json!(0.3));
    }

    let factory = nodaw_dsp::factories::DefaultEffectFactory;
    let prepared = nodaw_dsp::engine::inserts::prepare_insert_updates(&plan, &[changed], &factory)
        .expect("the reverb changes in place");

    assert_eq!(prepared.len(), 1);

    let diff = nodaw_dsp::engine::PreparedDiff::inserts(prepared);
    let mut block = vec![0.0f32; 512];

    engine.set_cost_clock(|| 0);

    let reclaimed = assert_no_alloc::assert_no_alloc(|| {
        let reclaimed = engine.apply_prepared(diff);

        engine.process(&mut block);
        engine.wrap(0);
        engine.process(&mut block);

        reclaimed
    });

    drop(reclaimed);
    drop(update);
}
