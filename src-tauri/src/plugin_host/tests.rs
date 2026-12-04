use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use nodaw_clap_fixtures::{
    state_bytes, Command as FixtureCommand, CALLBACKS, CHANGED_LATENCY, COMMAND_ID, CRASH, DELAY,
    GAIN, HANG, OFFLINE_CRASH, PARAM_ID, POSITION_ID, SLOW_LOADER, SLOW_LOAD_MS, TONE,
};
use nodaw_dsp::engine::{chase_events, Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::offline::OfflineError;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::library::PackFileLibrary;
use nodaw_dsp::traits::{EngineFactories, Instrument, SplitEvent, SplitEventKind};
use nodaw_dsp::{OfflineRenderOptions, OfflineRenderer};

use super::factory::Plugins;
use super::frozen::FrozenStore;
use super::hub::{PluginHub, MAX_INSTANCES};
use super::stream::LATENCY_FRAMES;
use super::{freeze_track, wrap, Mode};

fn artifacts() -> (PathBuf, PathBuf) {
    let exe = std::env::current_exe().expect("test binary");
    let profile = exe
        .parent()
        .and_then(Path::parent)
        .expect("target/<profile>")
        .to_path_buf();
    let helper = profile.join(format!("nodaw-plugin-host{}", std::env::consts::EXE_SUFFIX));
    let fixtures = newest(
        &profile,
        &format!(
            "{}nodaw_clap_fixtures{}",
            std::env::consts::DLL_PREFIX,
            std::env::consts::DLL_SUFFIX
        ),
    );

    if !helper.exists() || !fixtures.exists() {
        let status = std::process::Command::new(env!("CARGO"))
            .args([
                "build",
                "-p",
                "nodaw-plugin-host",
                "-p",
                "nodaw-clap-fixtures",
            ])
            .status()
            .expect("cargo");

        assert!(
            status.success(),
            "building the plugin host and fixtures failed"
        );
    }

    (helper, fixtures)
}

fn newest(profile: &Path, name: &str) -> PathBuf {
    [profile.join(name), profile.join("deps").join(name)]
        .into_iter()
        .filter_map(|candidate| {
            let modified = std::fs::metadata(&candidate).ok()?.modified().ok()?;

            Some((modified, candidate))
        })
        .max()
        .map_or_else(|| profile.join(name), |(_, candidate)| candidate)
}

fn scratch(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("nodaw-plugin-test-{}-{name}", std::process::id()))
}

fn context(name: &str) -> Plugins {
    Plugins {
        hub: Arc::new(PluginHub::new(
            Some(artifacts().0),
            nodaw_plugin_ipc::client::default_ring_dir(),
            MAX_INSTANCES,
            Default::default(),
        )),
        frozen: Arc::new(FrozenStore::new(&scratch(name))),
        takes: Arc::new(FrozenStore::takes(&scratch(name))),
        bounced: Arc::new(crate::render_ahead::BounceStore::new(&scratch(name))),
    }
}

fn clap_params(plugin: &str, params: &[(u32, f64)]) -> serde_json::Value {
    serde_json::json!({
        "pluginId": plugin,
        "version": "1.0.0",
        "file": artifacts().1.to_string_lossy(),
        "params": params.iter().map(|(id, value)| (id.to_string(), serde_json::json!(value))).collect::<serde_json::Map<_, _>>(),
        "node": "track:plugin",
    })
}

fn clap(plugin: &str, params: &[(u32, f64)]) -> InstrumentPlan {
    InstrumentPlan {
        kind: "clap".into(),
        gain_db: 0.0,
        params: clap_params(plugin, params),
    }
}

fn clap_fx(plugin: &str) -> InsertPlan {
    InsertPlan {
        kind: "clapFx".into(),
        params: clap_params(plugin, &[]),
    }
}

fn track(id: &str, instrument: InstrumentPlan, pan: f32, inserts: Vec<InsertPlan>) -> TrackPlan {
    TrackPlan {
        id: id.into(),
        instrument,
        gain_db: 0.0,
        pan,
        mute: false,
        solo: false,
        bus: "master".into(),
        sends: Vec::new(),
        inserts,
    }
}

fn note(track: &str, frame: u64, id: u64, pitch: u8, on: bool) -> PlanEvent {
    let kind = if on {
        PlanEventKind::NoteOn {
            track: track.into(),
            id,
            pitch,
            velocity: 127,
            articulation: None,
            glide: false,
        }
    } else {
        PlanEventKind::NoteOff {
            track: track.into(),
            id,
            pitch,
        }
    };

    PlanEvent { frame, kind }
}

fn plan(tracks: Vec<TrackPlan>, mut events: Vec<PlanEvent>, frames: u64) -> RenderPlan {
    events.sort_by_key(|event| event.frame);

    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: frames,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks,
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "plugin-host-tests".into(),
    }
}

fn factories(plugins: &Plugins, mode: Mode) -> EngineFactories {
    wrap(
        EngineFactories {
            instruments: Arc::new(DefaultInstrumentFactory::exporting(None)),
            effects: EngineFactories::default().effects,
        },
        plugins,
        mode,
    )
}

fn offline(
    plan: &RenderPlan,
    plugins: &Plugins,
    cancel: &AtomicBool,
) -> Result<Vec<f32>, OfflineError> {
    let options = OfflineRenderOptions {
        block_frames: 256,
        max_tail_seconds: 1.0,
    };
    let mut renderer =
        OfflineRenderer::with_factories(plan, options, factories(plugins, Mode::Offline))?;

    renderer.render(cancel, &mut |_, _| {})
}

fn render(plan: &RenderPlan, plugins: &Plugins) -> Vec<f32> {
    offline(plan, plugins, &AtomicBool::new(false)).expect("render")
}

fn onset(samples: &[f32], channel: usize) -> Option<usize> {
    samples
        .chunks(2)
        .position(|frame| frame[channel].abs() > 1e-6)
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0, |peak, sample| peak.max(sample.abs()))
}

fn play(engine: &mut Engine, blocks: usize) -> f32 {
    let mut block = vec![0.0f32; 256 * 2];

    for _ in 0..blocks {
        engine.process(&mut block);
        std::thread::sleep(Duration::from_millis(2));
    }

    peak(&block)
}

fn native_box(name: &str, from: usize, to: usize) -> InstrumentPlan {
    let mut wav = Vec::new();
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::new(std::io::Cursor::new(&mut wav), spec).expect("wav");

    for frame in 0..to + 1_000 {
        let value = match (from..to).contains(&frame) {
            true if frame % 2 == 0 => 0.5f32,
            true => -0.5,
            false => 0.0,
        };

        writer.write_sample(value).expect("sample");
        writer.write_sample(value).expect("sample");
    }

    writer.finalize().expect("finalize");

    let path = format!("@test/plugin-{}-{name}.wav", std::process::id());

    PackFileLibrary::register(&path, &wav).expect("register");

    InstrumentPlan {
        kind: "stem".into(),
        gain_db: 0.0,
        params: serde_json::json!({ "path": path }),
    }
}

fn wait_for(mut condition: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + Duration::from_secs(5);

    while Instant::now() < deadline {
        if condition() {
            return true;
        }

        std::thread::sleep(Duration::from_millis(10));
    }

    false
}

#[test]
fn notes_land_at_their_frames_and_line_up_with_a_native_track() {
    let plugins = context("onsets");
    let song = plan(
        vec![
            track(
                "native",
                native_box("onset", 1_000, 5_000),
                -1.0,
                Vec::new(),
            ),
            track(
                "plugin",
                clap(TONE, &[(PARAM_ID, 0.5)]),
                1.0,
                vec![clap_fx(DELAY)],
            ),
        ],
        vec![
            note("plugin", 1_000, 1, 60, true),
            note("plugin", 5_000, 1, 60, false),
        ],
        48_000,
    );
    let output = render(&song, &plugins);

    assert_eq!(onset(&output, 0), Some(1_000), "native track");
    assert_eq!(onset(&output, 1), Some(1_000), "the plugin track, through the proxy delay and a 64-frame plugin latency, lands on the same frame");

    let end = output
        .chunks(2)
        .skip(1_000)
        .position(|frame| frame[1].abs() < 1e-6)
        .map(|frames| frames + 1_000);

    assert_eq!(end, Some(5_000), "the note ends on its frame");
}

#[test]
fn a_latent_plugin_on_a_bus_keeps_a_send_to_another_bus_aligned() {
    let plugins = context("bus-latency");
    let mut grouped = track(
        "grouped",
        native_box("grouped", 1_000, 5_000),
        0.0,
        Vec::new(),
    );

    grouped.bus = "music".into();
    grouped.sends = vec![SendPlan {
        bus: "fx".into(),
        gain_db: 0.0,
    }];

    let bus = |id: &str, pan: f32, inserts: Vec<InsertPlan>| BusPlan {
        id: id.into(),
        gain_db: 0.0,
        pan,
        mute: false,
        output: "master".into(),
        inserts,
    };
    let mut song = plan(vec![grouped], Vec::new(), 48_000);

    song.buses = vec![
        bus("music", -1.0, vec![clap_fx(DELAY)]),
        bus("fx", 1.0, Vec::new()),
    ];

    let output = render(&song, &plugins);

    assert_eq!(onset(&output, 0), Some(1_000), "the bus with the plugin");
    assert_eq!(onset(&output, 1), Some(1_000), "the send arrives with it");
}

#[test]
fn a_lane_moves_a_plugin_effect_parameter() {
    let plugins = context("plugin-lane");
    let mut song = plan(
        vec![track(
            "gained",
            native_box("gained", 0, 47_000),
            0.0,
            vec![InsertPlan {
                kind: "clapFx".into(),
                params: clap_params(GAIN, &[(PARAM_ID, 1.0)]),
            }],
        )],
        Vec::new(),
        48_000,
    );
    let point = |frame, value| AutomationPoint {
        frame,
        value,
        shape: AutomationShape::Linear,
    };

    song.automation = vec![AutomationLane {
        scope: None,
        track: "gained".into(),
        target: AutomationTarget::Insert {
            slot: 0,
            param: AutomationParam::PluginParam { id: PARAM_ID },
        },
        points: vec![point(24_000, 1.0), point(40_000, 0.0)],
    }];

    for block in [512usize, 96] {
        let mut engine = Engine::with_factories(
            &song,
            OutputMode::Export,
            factories(&plugins, Mode::Offline),
        )
        .expect("engine");
        let mut output = vec![0.0f32; 48_000 * 2];

        for chunk in output.chunks_mut(block * 2) {
            engine.process(chunk);
        }

        let latency = engine.latency_frames() as usize;
        let at = |frame: usize| peak(&output[(frame + latency) * 2..(frame + latency + 400) * 2]);

        let full = at(10_000);

        assert!(
            full > 0.3,
            "block {block}: the plan's value before the lane, {full}"
        );
        assert!(
            (at(32_000) / full - 0.5).abs() < 0.1,
            "block {block}: halfway down the ramp, {}",
            at(32_000) / full
        );
        assert!(
            at(42_000) < 0.01,
            "block {block}: the lane's last value holds"
        );

        engine.seek(1_000);
        let mut again = vec![0.0f32; 4_096 * 2];

        for chunk in again.chunks_mut(block * 2) {
            engine.process(chunk);
        }

        assert!(
            peak(&again[(latency + 1_000) * 2..]) > full * 0.95,
            "block {block}: back to the plan's value"
        );
    }
}

#[test]
fn seek_and_loop_leave_no_stuck_notes() {
    let plugins = context("seek");
    let song = plan(
        vec![track("plugin", clap(TONE, &[]), 0.0, Vec::new())],
        vec![
            note("plugin", 0, 1, 60, true),
            note("plugin", 96_000, 1, 60, false),
        ],
        144_000,
    );
    let mut engine = Engine::with_factories(
        &song,
        OutputMode::Export,
        factories(&plugins, Mode::Offline),
    )
    .expect("engine");
    let mut block = vec![0.0f32; 24_000 * 2];

    engine.process(&mut block);
    assert!(peak(&block) > 0.1, "the held note sounds");

    engine.seek(60_000);
    engine.process(&mut block);
    assert!(
        block.iter().all(|sample| *sample == 0.0),
        "a seek past the note-on leaves nothing hanging"
    );

    engine.seek(0);
    engine.process(&mut block);
    assert!(peak(&block) > 0.1, "looping back replays the note");
}

#[test]
fn a_note_held_to_the_end_ends_with_the_song() {
    let plugins = context("held-to-end");
    let song = plan(
        vec![track("plugin", clap(TONE, &[]), 0.0, Vec::new())],
        vec![
            note("plugin", 0, 1, 60, true),
            note("plugin", 48_000, 1, 60, false),
        ],
        48_000,
    );
    let mut renderer = OfflineRenderer::with_factories(
        &song,
        OfflineRenderOptions::SONG_EXPORT,
        factories(&plugins, Mode::Offline),
    )
    .expect("renderer");
    let rendered = renderer
        .render(&AtomicBool::new(false), &mut |_, _| {})
        .expect("render");

    assert!(peak(&rendered[..24_000 * 2]) > 0.1, "the note sounds");
    assert!(
        rendered.len() < (48_000 + 24_000) * 2,
        "the render ends with the note, not at the tail limit ({} frames)",
        rendered.len() / 2
    );
}

#[test]
#[ignore = "needs the named plugin installed"]
fn manual_held_to_the_end_ends_with_the_song() {
    let spec = std::env::var("NODAW_MANUAL_HELD_END").expect("NODAW_MANUAL_HELD_END");
    let (plugin_id, file) = spec.split_once('|').expect("<plugin id>|<file>");
    let plugins = context("held-to-end-real");
    let params = serde_json::json!({
        "pluginId": plugin_id, "version": "1.0.0", "file": file, "params": {},
    });
    let song = plan(
        vec![track(
            "synth",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        vec![
            note("synth", 0, 1, 48, true),
            note("synth", 96_000, 1, 48, false),
        ],
        96_000,
    );
    let mut renderer = OfflineRenderer::with_factories(
        &song,
        OfflineRenderOptions::SONG_EXPORT,
        factories(&plugins, Mode::Offline),
    )
    .expect("renderer");
    let rendered = renderer
        .render(&AtomicBool::new(false), &mut |_, _| {})
        .expect("render");

    println!(
        "{} frames, the note {:.3}, a second after the end {:.4}",
        rendered.len() / 2,
        peak(&rendered[..96_000 * 2]),
        peak(&rendered[(144_000 * 2).min(rendered.len())..])
    );
    assert!(
        rendered.len() < (96_000 + 10 * 48_000) * 2,
        "the render ends with the note"
    );

    let mut engine = Engine::with_factories(
        &song,
        OutputMode::Export,
        factories(&plugins, Mode::Offline),
    )
    .expect("engine");
    let mut block = vec![0.0f32; 24_000 * 2];

    engine.process(&mut block);
    println!("held {:.3}", peak(&block));
    engine.seek(120_000);
    engine.process(&mut block);
    engine.process(&mut block);
    println!("after a seek past the note {:.4}", peak(&block));
    assert!(peak(&block) < 1.0e-3, "a seek leaves no note sounding");
}

#[test]
fn contended_audio_entry_preserves_note_off_and_seek() {
    let plugins = context("contended-entry");
    let params =
        nodaw_dsp::plugin::ClapPluginParams::parse(&clap_params(TONE, &[])).expect("params");
    let prepared = plugins
        .hub
        .instantiate(&params, Mode::Offline, true, &Default::default())
        .expect("instance");
    let instance = prepared.instance.clone();
    let mut voice = super::proxy::ClapInstrument::new(
        prepared.instance,
        prepared.token,
        prepared.desired,
        0.0,
        Vec::new(),
    );
    let on = SplitEventKind::NoteOn {
        id: 1,
        pitch: 60,
        velocity: 127,
        articulation: Articulation::Normal,
        glide: false,
    };
    let off = SplitEventKind::NoteOff { id: 1, pitch: 60 };
    let mut block = [0.0f32; 512];
    let play = |voice: &mut super::proxy::ClapInstrument, block: &mut [f32]| {
        for _ in 0..6 {
            voice.render(&[], block, 48_000.0);
        }
    };

    voice.handle_event(on);
    play(&mut voice, &mut block);
    assert!(peak(&block) > 0.1);

    let guard = instance
        .audio
        .enter()
        .expect("other engine holds the stream");
    voice.handle_event(off);
    drop(guard);
    play(&mut voice, &mut block);
    assert_eq!(
        peak(&block),
        0.0,
        "contended NoteOff is replayed, not forgotten"
    );

    voice.handle_event(on);
    play(&mut voice, &mut block);
    let guard = instance
        .audio
        .enter()
        .expect("other engine holds the stream");
    voice.render(
        &[SplitEvent {
            frame: 3,
            kind: off,
        }],
        &mut block,
        48_000.0,
    );
    drop(guard);
    play(&mut voice, &mut block);
    assert_eq!(peak(&block), 0.0, "a missed render retains its NoteOff");

    voice.handle_event(on);
    play(&mut voice, &mut block);
    let guard = instance
        .audio
        .enter()
        .expect("other engine holds the stream");
    voice.seek(48_000);
    drop(guard);
    play(&mut voice, &mut block);
    assert_eq!(
        peak(&block),
        0.0,
        "contended seek still resets the held note"
    );
    let stream = instance.audio.enter().expect("stream recovered");
    assert_eq!(stream.position(), 48_000 + 6 * 256);
}

#[test]
fn a_crash_or_a_hang_leaves_the_engine_and_other_tracks_running() {
    for plugin in [CRASH, HANG] {
        let plugins = context("crash");
        let song = plan(
            vec![
                track("native", native_box(plugin, 0, 96_000), -1.0, Vec::new()),
                track("plugin", clap(plugin, &[]), 1.0, Vec::new()),
            ],
            vec![
                note("plugin", 4_800, 1, 60, true),
                note("plugin", 24_000, 2, 0, true),
            ],
            96_000,
        );
        let mut engine =
            Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
                .expect("engine");
        let mut block = vec![0.0f32; 256 * 2];
        let mut slowest = Duration::ZERO;
        let mut native_after = 0.0f32;

        for index in 0..(96_000 / 256) {
            let started = Instant::now();

            engine.process(&mut block);
            slowest = slowest.max(started.elapsed());
            std::thread::sleep(Duration::from_micros(500));

            if index * 256 > 48_000 {
                native_after = native_after.max(
                    block
                        .chunks(2)
                        .map(|frame| frame[0].abs())
                        .fold(0.0, f32::max),
                );
            }
        }

        assert!(
            slowest < Duration::from_millis(50),
            "{plugin}: an engine block took {slowest:?}"
        );
        assert!(
            native_after > 0.3,
            "{plugin}: the native track keeps playing"
        );

        if plugin == CRASH {
            assert!(
                wait_for(|| plugins.hub.telemetry()[0].crashed),
                "the crash shows"
            );
        }

        let telemetry = plugins.hub.telemetry();

        assert!(
            telemetry[0].misses > 0,
            "{plugin}: the dead or stuck plugin shows as misses"
        );
        assert_eq!(telemetry[0].node.as_deref(), Some("track:plugin"));
        assert!(
            wait_for(|| plugins.hub.telemetry()[0].warning.is_some()),
            "{plugin}: a throttled warning"
        );
    }
}

#[test]
fn a_parameter_only_swap_hands_over_without_a_gap() {
    let plugins = context("swap");
    let first = plan(
        vec![track(
            "plugin",
            clap(TONE, &[(PARAM_ID, 0.25)]),
            0.0,
            Vec::new(),
        )],
        vec![note("plugin", 0, 1, 60, true)],
        48_000 * 60,
    );
    let with = |level: f64| {
        let mut changed = first.clone();

        changed.tracks[0].instrument = clap(TONE, &[(PARAM_ID, level)]);
        changed
    };
    let mut engine =
        Engine::with_factories(&first, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("first");
    let before = answered(&mut engine, &plugins, 40)
        .last()
        .copied()
        .unwrap_or(0.0);

    assert!(before > 0.1);

    drop(Engine::prepare_with(&with(0.6), factories(&plugins, Mode::Live)).expect("discarded"));

    let prepared =
        Engine::prepare_with(&with(1.0), factories(&plugins, Mode::Live)).expect("second");

    assert!(
        answered(&mut engine, &plugins, 20)
            .iter()
            .all(|level| *level == before),
        "preparing does not touch the playing instance"
    );
    assert_eq!(
        plugins.hub.telemetry().len(),
        1,
        "no second helper for a parameter change"
    );

    let frame = engine.frame();
    let second = with(1.0);

    engine.swap(prepared, frame);
    engine.chase(&chase_events(&second, frame));

    let levels = answered(&mut engine, &plugins, 40);
    let lowest = levels.iter().copied().fold(f32::MAX, f32::min);
    let last = levels.last().copied().unwrap_or(0.0);

    assert!(
        levels.len() >= 20,
        "most blocks were answered: {}",
        levels.len()
    );
    assert!(
        lowest >= before * 0.99,
        "no gap or dip during the handover: {lowest} against {before}"
    );
    assert!(
        (last / before - 4.0).abs() < 0.01,
        "the new level survived the swap's seek: {before} → {last}"
    );
}

fn answered(engine: &mut Engine, plugins: &Plugins, blocks: usize) -> Vec<f32> {
    let mut block = vec![0.0f32; 256 * 2];
    let misses = || {
        plugins
            .hub
            .telemetry()
            .iter()
            .map(|entry| entry.misses)
            .sum::<u64>()
    };
    let mut levels = Vec::new();

    for _ in 0..blocks {
        let before = misses();

        engine.process(&mut block);

        if misses() == before {
            levels.push(peak(&block));
        }

        std::thread::sleep(Duration::from_millis(2));
    }

    levels
}

#[test]
fn equal_low_id_bits_stay_separate_and_overflows_leave_no_note_hanging() {
    let plugins = context("ids");
    let high = 0x8000_0001;
    let song = plan(
        vec![track(
            "plugin",
            clap(TONE, &[(PARAM_ID, 0.25)]),
            0.0,
            Vec::new(),
        )],
        vec![
            note("plugin", 0, 1, 60, true),
            note("plugin", 0, high, 60, true),
            note("plugin", 24_000, 1, 60, false),
            note("plugin", 48_000, high, 60, false),
        ],
        72_000,
    );
    let output = render(&song, &plugins);
    let at = |frame: usize| output[frame * 2].abs();

    assert!(
        (at(12_000) / at(36_000) - 2.0).abs() < 1e-3,
        "two notes, then one: {} {}",
        at(12_000),
        at(36_000)
    );
    assert_eq!(at(60_000), 0.0, "both released");

    let short = (0..3_000u64).flat_map(|id| {
        [
            note("plugin", 100, 10 + id, 40 + (id % 60) as u8, true),
            note("plugin", 100, 10 + id, 40 + (id % 60) as u8, false),
        ]
    });
    let long = (0..600u64).flat_map(|id| {
        [
            note("plugin", 110, 10_000 + id, 40 + (id % 60) as u8, true),
            note("plugin", 24_000, 10_000 + id, 40 + (id % 60) as u8, false),
        ]
    });
    let mut events: Vec<PlanEvent> = short.chain(long).collect();

    events.push(note("plugin", 0, 1, 60, true));
    events.push(note("plugin", 36_000, 1, 60, false));

    let flood = plan(
        vec![track(
            "plugin",
            clap(TONE, &[(PARAM_ID, 0.001)]),
            0.0,
            Vec::new(),
        )],
        events,
        48_000,
    );
    let mut renderer = OfflineRenderer::with_factories(
        &flood,
        OfflineRenderOptions {
            block_frames: 256,
            max_tail_seconds: 1.0,
        },
        factories(&plugins, Mode::Offline),
    )
    .expect("flood");

    let polling = Arc::new(AtomicBool::new(true));
    let poller = {
        let (hub, polling) = (plugins.hub.clone(), polling.clone());

        std::thread::spawn(move || {
            while polling.load(Ordering::Relaxed) {
                let _ = hub.telemetry();
            }
        })
    };
    let output = renderer
        .render(&AtomicBool::new(false), &mut |_, _| {})
        .expect("render");

    polling.store(false, Ordering::Relaxed);
    poller.join().expect("poller");

    let telemetry = plugins
        .hub
        .telemetry()
        .into_iter()
        .find(|entry| entry.overflows > 0)
        .expect("an overflow was reported");
    let single = 0.001 * std::f32::consts::FRAC_1_SQRT_2;

    assert!(
        telemetry.dropped_notes > 0,
        "notes past the table were counted, not started"
    );
    assert!(
        output[30_000 * 2..36_000 * 2]
            .iter()
            .all(|sample| (sample.abs() - single).abs() < 1e-6),
        "only the long note sounds after the flood's note-offs"
    );
    assert!(
        output[40_000 * 2..].iter().all(|sample| *sample == 0.0),
        "nothing hangs"
    );
}

#[test]
fn a_registered_state_loads_and_wins_over_its_origin_preset() {
    let plugins = context("state");
    let blob: Vec<u8> = (0..4_000u32).map(|index| (index * 7 % 251) as u8).collect();
    let state = state_bytes(0.9, &blob);
    let sha256 = super::states::hash(&state);
    let mut params = clap_params(TONE, &[]);

    plugins
        .hub
        .states()
        .register(&sha256, state.clone())
        .expect("register");
    params["stateRef"] = serde_json::json!(sha256);
    params["preset"] = serde_json::json!({ "key": "quiet" });

    let mut song = plan(
        vec![track(
            "plugin",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        vec![note("plugin", 0, 1, 60, true)],
        4_800,
    );
    let level = peak(&render(&song, &plugins)) / std::f32::consts::FRAC_1_SQRT_2;

    assert!(
        (level - 0.9).abs() < 1e-4,
        "the state's level, not the preset's 0.25: {level}"
    );
    assert!(
        plugins
            .hub
            .states()
            .register(&sha256, vec![1, 2, 3])
            .is_err(),
        "a blob must match its hash"
    );

    let refused = state[..100].to_vec();
    let refused_sha = super::states::hash(&refused);

    plugins
        .hub
        .states()
        .register(&refused_sha, refused)
        .expect("register");

    for state_ref in [refused_sha, "0".repeat(64)] {
        song.tracks[0].instrument.params["stateRef"] = serde_json::json!(state_ref);

        assert!(matches!(
            offline(&song, &plugins, &AtomicBool::new(false)),
            Err(OfflineError::Failed(_))
        ));
    }
}

#[test]
fn offline_failures_are_errors_and_a_cancelled_hang_ends() {
    let plugins = context("failures");
    let mut missing = clap(TONE, &[]);

    missing.params["file"] = serde_json::json!("/nowhere/missing.clap");

    let unavailable = plan(
        vec![track("plugin", missing, 0.0, Vec::new())],
        vec![note("plugin", 0, 1, 60, true)],
        4_800,
    );

    assert!(
        matches!(
            offline(&unavailable, &plugins, &AtomicBool::new(false)),
            Err(OfflineError::Failed(_))
        ),
        "an unavailable plugin fails the render"
    );

    let crashing = plan(
        vec![track("plugin", clap(CRASH, &[]), 0.0, Vec::new())],
        vec![
            note("plugin", 0, 1, 60, true),
            note("plugin", 24_000, 2, 0, true),
        ],
        96_000,
    );

    assert!(
        matches!(
            offline(&crashing, &plugins, &AtomicBool::new(false)),
            Err(OfflineError::Failed(_))
        ),
        "a crash mid-render fails it"
    );

    let freeze = freeze_track(
        &crashing,
        "plugin",
        factories(&plugins, Mode::Offline),
        &plugins.frozen,
        &AtomicBool::new(false),
        None,
    );

    assert!(freeze.is_err(), "a crashing freeze fails");
    assert_eq!(
        std::fs::read_dir(scratch("failures").join("frozen"))
            .map(|entries| entries.count())
            .unwrap_or(0),
        0,
        "and writes nothing"
    );

    let hanging = plan(
        vec![track("plugin", clap(HANG, &[]), 0.0, Vec::new())],
        vec![note("plugin", 0, 1, 0, true)],
        96_000,
    );
    let cancel = Arc::new(AtomicBool::new(false));
    let canceller = {
        let cancel = cancel.clone();

        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            cancel.store(true, Ordering::Relaxed);
        })
    };
    let started = Instant::now();

    assert!(matches!(
        offline(&hanging, &plugins, &cancel),
        Err(OfflineError::Cancelled)
    ));
    assert!(
        started.elapsed() < Duration::from_secs(3),
        "the cancel took {:?}",
        started.elapsed()
    );
    canceller.join().expect("canceller");
    let _ = std::fs::remove_dir_all(scratch("failures"));
}

#[test]
fn a_latency_change_asks_for_a_rebuild_and_notices_keep_flowing() {
    let plugins = context("latency");
    let song = plan(
        vec![track("plugin", clap(CALLBACKS, &[]), 0.0, Vec::new())],
        vec![note("plugin", 0, 1, 60, true)],
        48_000 * 60,
    );
    let mut engine =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("engine");

    play(&mut engine, 10);

    let instance = plugins.hub.telemetry()[0].instance;

    assert_eq!(engine.latency_frames(), LATENCY_FRAMES as u32);
    assert!(!engine.needs_compaction());

    plugins
        .hub
        .set_param(
            instance,
            COMMAND_ID,
            f64::from(FixtureCommand::Flush as u32),
        )
        .expect("flush command");
    assert!(wait_for(
        || plugins.hub.instances()[0].params.get(PARAM_ID) == Some(0.75)
    ));

    plugins
        .hub
        .set_param(
            instance,
            COMMAND_ID,
            f64::from(FixtureCommand::Latency as u32),
        )
        .expect("latency command");
    assert!(wait_for(|| {
        play(&mut engine, 1);

        engine.needs_compaction()
    }));

    let rebuilt =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("rebuilt");

    assert_eq!(
        rebuilt.latency_frames(),
        LATENCY_FRAMES as u32 + CHANGED_LATENCY
    );
    assert_eq!(plugins.hub.telemetry()[0].latency, CHANGED_LATENCY);
}

#[test]
fn a_song_switched_back_to_finds_its_plugins_loaded() {
    let plugins = context("kept");
    let song = plan(
        vec![track("plugin", clap(TONE, &[]), 0.0, Vec::new())],
        Vec::new(),
        48_000,
    );
    let first = Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
        .expect("first");
    let spawned = plugins.hub.spawned();

    drop(first);

    let again = Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
        .expect("again");

    assert_eq!(plugins.hub.spawned(), spawned, "kept, not started again");
    drop(again);
}

#[test]
fn a_callback_of_several_engine_blocks_plays_every_plugin_block() {
    super::note_callback_frames(480);

    let plugins = context("callback");
    let song = plan(
        vec![track("plugin", clap(TONE, &[]), 0.0, Vec::new())],
        vec![note("plugin", 0, 1, 60, true)],
        48_000 * 60,
    );
    let mut engine =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("engine");
    let mut callback = vec![0.0f32; 480 * 2];
    let period = Duration::from_millis(10);
    let mut next = Instant::now();

    for _ in 0..200 {
        engine.process(&mut callback);
        next += period;
        std::thread::sleep(next.saturating_duration_since(Instant::now()));
    }

    let telemetry = plugins.hub.telemetry();

    assert_eq!(
        engine.latency_frames(),
        512,
        "a callback rounded up to 128 frames"
    );
    assert_eq!(telemetry[0].pipeline, 512);
    assert!(peak(&callback) > 0.01, "the plugin plays");
    assert_eq!(telemetry[0].misses, 0, "no plugin block comes too late");
}

#[test]
fn inserts_follow_the_timeline_after_a_seek() {
    let plugins = context("position");
    let mut song = plan(
        vec![track(
            "native",
            native_box("position", 0, 96_000),
            0.0,
            vec![clap_fx(GAIN)],
        )],
        Vec::new(),
        96_000,
    );

    song.master.inserts.push(clap_fx(GAIN));

    let mut engine = Engine::with_factories(
        &song,
        OutputMode::Export,
        factories(&plugins, Mode::Offline),
    )
    .expect("engine");
    let mut block = vec![0.0f32; 256 * 2];

    engine.seek(48_000);

    for _ in 0..4 {
        engine.process(&mut block);
    }

    let telemetry = plugins.hub.telemetry();

    assert_eq!(telemetry.len(), 2);

    for entry in telemetry {
        let position = plugins
            .hub
            .query_params(entry.instance)
            .expect("params")
            .into_iter()
            .find(|param| param.id == POSITION_ID)
            .expect("position")
            .value;

        assert!(
            (48_000.0..48_000.0 + 4.0 * 256.0).contains(&position),
            "insert {} saw position {position}",
            entry.instance
        );
    }
}

#[test]
fn parallel_preparations_never_pass_the_limit() {
    let hub = Arc::new(PluginHub::new(
        Some(artifacts().0),
        nodaw_plugin_ipc::client::default_ring_dir(),
        2,
        Default::default(),
    ));
    let params =
        nodaw_dsp::plugin::ClapPluginParams::parse(&clap_params(TONE, &[])).expect("params");
    let threads: Vec<_> = (0..6)
        .map(|_| {
            let (hub, params) = (hub.clone(), params.clone());

            std::thread::spawn(move || {
                hub.instantiate(&params, Mode::Offline, true, &Default::default())
                    .map(|prepared| prepared.instance)
            })
        })
        .collect();
    let results: Vec<_> = threads
        .into_iter()
        .map(|thread| thread.join().expect("thread"))
        .collect();
    let started = results.iter().filter(|result| result.is_ok()).count();

    assert_eq!(started, 2, "exactly the limit");
    assert_eq!(hub.reserved(), 2);
    drop(results);
    assert_eq!(hub.reserved(), 2, "warm instances keep their places");
    assert!(hub.warm.evict_one() && hub.warm.evict_one());
    assert_eq!(hub.reserved(), 0, "places come back with the instances");
}

#[test]
fn freeze_refuses_bad_plans_before_starting_a_plugin() {
    let plugins = context("refuse");
    let long = plan(
        vec![track("plugin", clap(TONE, &[]), 0.0, Vec::new())],
        Vec::new(),
        48_000 * 60 * 40,
    );
    let mut invalid = long.clone();

    invalid.version = PLAN_VERSION + 1;

    for plan in [long, invalid] {
        assert!(freeze_track(
            &plan,
            "plugin",
            factories(&plugins, Mode::Offline),
            &plugins.frozen,
            &AtomicBool::new(false),
            None
        )
        .is_err());
        assert_eq!(plugins.hub.reserved(), 0, "no helper was started");
    }
}

#[test]
fn a_song_length_frozen_track_plays_back_and_survives_reopen_and_damage() {
    let plugins = context("freeze");
    let song = plan(
        vec![track(
            "plugin",
            InstrumentPlan {
                gain_db: 2.0,
                ..clap(TONE, &[(PARAM_ID, 0.8)])
            },
            0.3,
            Vec::new(),
        )],
        vec![
            note("plugin", 2_000, 1, 62, true),
            note("plugin", 48_000 * 70, 1, 62, false),
        ],
        48_000 * 71,
    );
    let frozen = freeze_track(
        &song,
        "plugin",
        factories(&plugins, Mode::Offline),
        &plugins.frozen,
        &AtomicBool::new(false),
        None,
    )
    .expect("freeze");
    let mut stem = song.clone();

    stem.tracks[0].instrument = InstrumentPlan {
        kind: "stem".into(),
        gain_db: 2.0,
        params: serde_json::json!({ "path": frozen.path }),
    };

    assert!(
        frozen.frames >= 48_000 * 71,
        "longer than a minute with its tail: {}",
        frozen.frames
    );

    let original = render(&song, &plugins);
    let mut renderer = OfflineRenderer::with_factories(
        &stem,
        OfflineRenderOptions {
            block_frames: 256,
            max_tail_seconds: 1.0,
        },
        factories(&plugins, Mode::Offline),
    )
    .expect("stem plan");

    assert_eq!(plugins.frozen.held(), 1, "loaded while a graph plays it");

    let replayed = renderer
        .render(&AtomicBool::new(false), &mut |_, _| {})
        .expect("stem render");
    let length = original.len().min(replayed.len());

    assert_eq!(onset(&replayed, 0), Some(2_000));
    assert!(
        original[..length] == replayed[..length],
        "the stem reproduces the plugin track"
    );
    drop(renderer);
    assert_eq!(plugins.frozen.held(), 0, "released with the last graph");

    let reopened = Plugins {
        hub: Arc::new(PluginHub::new(
            None,
            nodaw_plugin_ipc::client::default_ring_dir(),
            MAX_INSTANCES,
            Default::default(),
        )),
        frozen: Arc::new(FrozenStore::new(&scratch("freeze"))),
        takes: Arc::new(FrozenStore::takes(&scratch("freeze"))),
        bounced: Arc::new(crate::render_ahead::BounceStore::new(&scratch("freeze"))),
    };
    let again = freeze_track(
        &song,
        "plugin",
        factories(&reopened, Mode::Offline),
        &reopened.frozen,
        &AtomicBool::new(false),
        None,
    )
    .expect("cache hit");

    assert_eq!(again, frozen);

    let file = reopened.frozen.file(&frozen.hash);
    let length = std::fs::metadata(&file).expect("stem").len();

    std::fs::OpenOptions::new()
        .write(true)
        .open(&file)
        .and_then(|handle| handle.set_len(length / 2))
        .expect("truncate");
    assert!(freeze_track(
        &song,
        "plugin",
        factories(&reopened, Mode::Offline),
        &reopened.frozen,
        &AtomicBool::new(false),
        None
    )
    .is_err());
    assert_eq!(
        freeze_track(
            &song,
            "plugin",
            factories(&plugins, Mode::Offline),
            &plugins.frozen,
            &AtomicBool::new(false),
            None
        )
        .expect("rendered again"),
        frozen
    );

    let cancelled = AtomicBool::new(true);
    let mut other = song.clone();

    other.duration_frames += 1;
    assert!(freeze_track(
        &other,
        "plugin",
        factories(&plugins, Mode::Offline),
        &plugins.frozen,
        &cancelled,
        None
    )
    .is_err());
    assert_eq!(
        std::fs::read_dir(scratch("freeze").join("frozen"))
            .expect("frozen dir")
            .count(),
        1,
        "only the finished stem"
    );
    let _ = std::fs::remove_dir_all(scratch("freeze"));
}

#[test]
#[ignore = "needs a CLAP plugin installed on the machine"]
fn manual_real_plugin_plays_live_and_exports_offline() {
    let file = std::env::var("NODAW_MANUAL_CLAP").expect("NODAW_MANUAL_CLAP");
    let id = std::env::var("NODAW_MANUAL_CLAP_ID").expect("NODAW_MANUAL_CLAP_ID");
    let mut params =
        serde_json::json!({ "pluginId": id, "version": "", "file": file, "params": {} });

    if let Ok(preset) = std::env::var("NODAW_MANUAL_PRESET") {
        params["preset"] = serde_json::json!({ "file": preset });
    }

    let mut events = Vec::new();

    for step in 0..16u64 {
        for (voice, key) in [57u8, 60, 64].into_iter().enumerate() {
            let id = step * 3 + voice as u64;

            events.push(note(
                "synth",
                step * 24_000,
                id,
                key + (step % 5) as u8,
                true,
            ));
            events.push(note(
                "synth",
                step * 24_000 + 19_200,
                id,
                key + (step % 5) as u8,
                false,
            ));
        }
    }

    let song = plan(
        vec![track(
            "synth",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: -6.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        events,
        48_000 * 8,
    );
    let plugins = context("manual");
    let started = Instant::now();
    let mut engine =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("live");
    let load = started.elapsed();
    let mut block = vec![0.0f32; 256 * 2];
    let mut slowest = Duration::ZERO;
    let mut loudest = 0.0f32;
    let period = Duration::from_secs_f64(256.0 / 48_000.0);
    let mut next = Instant::now();

    for _ in 0..(8 * 48_000 / 256) {
        let started = Instant::now();

        engine.process(&mut block);
        slowest = slowest.max(started.elapsed());
        loudest = loudest.max(peak(&block));
        next += period;
        std::thread::sleep(next.saturating_duration_since(Instant::now()));
    }

    let live = plugins.hub.telemetry();
    let exported = render(&song, &plugins);
    let path = std::env::temp_dir().join("nodaw-manual-plugin.wav");

    nodaw_dsp::offline::write_wav(&path, &exported, nodaw_dsp::SampleFormat::F32, 48_000)
        .expect("wav");
    println!(
        "live: prepare {load:?}, slowest engine block {slowest:?}, peak {loudest:.3}, {live:?}"
    );
    println!(
        "offline: {} frames, peak {:.3}, written to {}",
        exported.len() / 2,
        peak(&exported),
        path.display()
    );

    assert!(
        loudest > 0.01 && peak(&exported) > 0.01,
        "the plugin made sound"
    );
    assert_eq!(live[0].misses, 0, "no late block at real-time pace");
}

#[test]
fn captures_follow_presets_and_changes() {
    use super::capture::{capture, CaptureRequest};

    let plugins = context("capture");
    let request = |state_ref: Option<String>, params: &[(&str, f64)]| CaptureRequest {
        plugin_id: TONE.into(),
        file: artifacts().1.to_string_lossy().into_owned(),
        state_ref,
        origin: Some(nodaw_dsp::plugin::ClapPresetRef {
            file: None,
            key: Some("quiet".into()),
        }),
        params: params
            .iter()
            .map(|(id, value)| (id.to_string(), *value))
            .collect(),
        texts: Default::default(),
    };
    let level = |captured: &super::capture::CapturedSound| {
        captured
            .params
            .iter()
            .find(|param| param.id == PARAM_ID)
            .map(|param| param.value)
    };
    let first = capture(&plugins.hub, &request(None, &[])).expect("capture");

    assert_eq!(level(&first), Some(0.25), "the origin preset loaded");

    let first_sha = first.state_sha256.clone().expect("the tone keeps a state");
    let changed = capture(
        &plugins.hub,
        &request(Some(first_sha.clone()), &[("1", 0.6)]),
    )
    .expect("change");
    let changed_sha = changed.state_sha256.clone().expect("state");

    assert_ne!(
        first_sha, changed_sha,
        "an accepted change is a new snapshot"
    );
    assert_eq!(level(&changed), Some(0.6));
    assert!(
        plugins.hub.states().get(&changed_sha).is_some(),
        "registered for plans"
    );

    let mut worded = request(Some(changed_sha.clone()), &[]);

    worded.texts = [("1", "30 %"), ("999", "1"), ("2", "loud")]
        .into_iter()
        .map(|(id, text)| (id.to_string(), text.to_string()))
        .collect();

    let read = capture(&plugins.hub, &worded).expect("texts");

    assert_eq!(level(&read), Some(0.3));
    assert_eq!(read.pages.len(), 1, "the main controls page");
    assert!(read.unread.contains(&999));

    let failed = capture(
        &plugins.hub,
        &request(None, &[("1", nodaw_clap_fixtures::SAVE_FAILS_AT)]),
    );

    assert!(
        failed
            .as_ref()
            .is_err_and(|error| error.contains("could not save")),
        "{:?}",
        failed.map(|captured| captured.state_sha256)
    );

    let mut params = clap_params(TONE, &[]);

    params["stateRef"] = serde_json::json!(changed_sha);

    let song = plan(
        vec![track(
            "plugin",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        vec![note("plugin", 0, 1, 60, true)],
        4_800,
    );
    let played = peak(&render(&song, &plugins)) / std::f32::consts::FRAC_1_SQRT_2;

    assert!((played - 0.6).abs() < 1e-4, "the snapshot plays: {played}");
}

#[test]
fn frozen_stems_travel_in_the_project_file() {
    use crate::persistence::project_store::{embed_frozen_stems, FrozenStems};

    let plugins = context("travel");
    let song = plan(
        vec![track(
            "plugin",
            clap(TONE, &[(PARAM_ID, 0.5)]),
            0.0,
            Vec::new(),
        )],
        vec![
            note("plugin", 0, 1, 60, true),
            note("plugin", 24_000, 1, 60, false),
        ],
        48_000,
    );
    let frozen = freeze_track(
        &song,
        "plugin",
        factories(&plugins, Mode::Offline),
        &plugins.frozen,
        &AtomicBool::new(false),
        None,
    )
    .expect("freeze");
    let flac = plugins.frozen.flac(&frozen.hash).expect("flac");
    let elsewhere = FrozenStore::new(&scratch("travel-elsewhere"));

    elsewhere
        .import(&frozen.hash, &flac, frozen.frames)
        .expect("import");
    assert_eq!(elsewhere.verify(&frozen.hash), Some(frozen.frames));

    let original = elsewhere.load(&frozen.path).expect("load");
    let cached = plugins.frozen.load(&frozen.path).expect("load");
    let worst = original
        .data
        .iter()
        .zip(&cached.data)
        .map(|(left, right)| (left - right).abs())
        .fold(0.0f32, f32::max);

    assert!(worst < 1.0 / 4_000_000.0, "24-bit FLAC round trip: {worst}");
    assert!(
        elsewhere
            .import(&frozen.hash, &flac, frozen.frames + 1)
            .is_err(),
        "a cached copy is a hit only at the declared length"
    );
    assert_eq!(
        elsewhere.verify(&frozen.hash),
        Some(frozen.frames),
        "a refused import leaves the intact copy"
    );

    let manifest = format!(
        r#"{{"format":{{"id":"nodaw/project","version":3}},"project":{{"id":"p1","name":"Song","createdAt":"t","updatedAt":"t"}},"songs":[{{"id":"s1","name":"Song 1","createdAt":"t","updatedAt":"t","frozen":[{{"track":"plugin","hash":"{}","fingerprint":"ab","frames":{}}}]}}],"settings":{{"portable":"small"}}}}"#,
        frozen.hash, frozen.frames
    );
    let small = crate::format::project::write::write_project(
        &manifest,
        &[crate::format::container::SongEntry {
            id: "s1".into(),
            score: "song tempo=120".into(),
        }],
    )
    .expect("project");
    let (collected, unavailable) =
        embed_frozen_stems(&small, plugins.frozen.as_ref()).expect("repack");
    let document = crate::format::project::open::open_project(&collected).expect("opens");

    assert!(unavailable.is_empty());
    assert_eq!(
        document.frozen.len(),
        1,
        "the collected copy carries the stem"
    );
    let _ = std::fs::remove_dir_all(scratch("travel"));
    let _ = std::fs::remove_dir_all(scratch("travel-elsewhere"));
}

#[test]
fn plugin_scans_are_cached() {
    let folder = scratch("catalog");
    let cache = scratch("catalog-cache");
    let file = folder.join("fixtures.clap");

    std::fs::create_dir_all(&folder).expect("folder");
    std::fs::copy(artifacts().1, &file).expect("copy");

    let progress = std::sync::Mutex::new(Vec::new());
    let reports = super::reports(
        &artifacts().0,
        &cache,
        std::slice::from_ref(&folder),
        &|done, total| progress.lock().expect("progress").push((done, total)),
    );

    assert_eq!(*progress.lock().expect("progress"), [(0, 1), (1, 1)]);
    let report = reports.first().expect("the fixture file");
    let tone = report
        .plugins
        .iter()
        .find(|plugin| plugin.id == TONE)
        .expect("the tone");

    assert_eq!(report.path, file.to_string_lossy());
    assert_eq!(tone.vendor, "NoDAW tests");
    assert!(
        cache.join("plugins").join("scans.json").exists(),
        "the scan is cached"
    );

    let again = super::reports(
        std::path::Path::new("/nonexistent/helper"),
        &cache,
        std::slice::from_ref(&folder),
        &|_, _| {},
    );

    assert_eq!(
        serde_json::to_value(&again).expect("json"),
        serde_json::to_value(&reports).expect("json"),
        "an unchanged file is not scanned again"
    );

    let presets = scratch("catalog-presets");
    let scans = cache.join("plugins").join("scans.json");
    let mut cached: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&scans).expect("scans")).expect("json");
    let folders = vec![presets.to_string_lossy().into_owned()];
    let entry = &mut cached["entries"][file.to_string_lossy().as_ref()];

    std::fs::create_dir_all(&presets).expect("presets");
    entry["report"]["presetFolders"] = serde_json::json!(folders);
    entry["presets"] = nodaw_plugin_ipc::client::folders_fingerprint(&folders).into();
    std::fs::write(&scans, serde_json::to_vec(&cached).expect("json")).expect("scans");

    let unchanged = super::reports(
        std::path::Path::new("/nonexistent/helper"),
        &cache,
        std::slice::from_ref(&folder),
        &|_, _| {},
    );

    assert!(
        unchanged[0].error.is_none(),
        "unchanged preset folders keep the scan"
    );
    std::fs::write(presets.join("new.vital"), b"{}").expect("a new preset");

    let rescanned = super::reports(
        std::path::Path::new("/nonexistent/helper"),
        &cache,
        std::slice::from_ref(&folder),
        &|_, _| {},
    );

    assert!(
        rescanned[0].error.is_some(),
        "a new preset file asks for a scan"
    );
    let _ = std::fs::remove_dir_all(presets);
    super::reports(
        &artifacts().0,
        &cache,
        std::slice::from_ref(&folder),
        &|_, _| {},
    );

    std::fs::OpenOptions::new()
        .append(true)
        .open(&file)
        .and_then(|mut handle| std::io::Write::write_all(&mut handle, b"\0"))
        .expect("change the file");

    for _ in 0..2 {
        let blocked = super::reports(
            &failing_helper(),
            &cache,
            std::slice::from_ref(&folder),
            &|_, _| {},
        );
        let report = blocked.first().expect("the blocklisted file");

        assert!(report.presets.is_empty());
        assert!(report.plugins.iter().all(|plugin| plugin
            .error
            .as_deref()
            .is_some_and(|error| error.starts_with("blocklisted"))));
        assert!(report.plugins.iter().any(|plugin| plugin.id == TONE));
    }

    super::unblock(&cache, &file).expect("unblock");

    let retried = super::reports(
        &artifacts().0,
        &cache,
        std::slice::from_ref(&folder),
        &|_, _| {},
    );

    assert!(retried[0]
        .plugins
        .iter()
        .all(|plugin| plugin.error.is_none()));
    let _ = std::fs::remove_dir_all(folder);
    let _ = std::fs::remove_dir_all(cache);
}

#[test]
fn a_plugin_that_crashes_offline_renders_in_the_realtime_mode_from_then_on() {
    use super::measure::{describe, SoundSource};
    use super::render_modes::RenderModes;

    let plugins = context("render-modes");
    let memory = scratch("render-modes").join("render-modes.json");
    let file = scratch("render-modes").join("fixtures.clap");

    std::fs::create_dir_all(file.parent().expect("folder")).expect("folder");
    std::fs::copy(artifacts().1, &file).expect("copy");
    plugins.hub.render_modes.keep_in(memory.clone());

    let source = SoundSource {
        plugin_id: OFFLINE_CRASH.into(),
        file: file.to_string_lossy().into_owned(),
        state_ref: None,
        origin: None,
        params: Default::default(),
    };
    let first = describe(&plugins, &source, &AtomicBool::new(false)).expect("measured again");

    assert!(first.lufs.is_some(), "{first:?}");
    assert_eq!(plugins.hub.render_modes.learned(), 1);

    describe(&plugins, &source, &AtomicBool::new(false)).expect("measured");
    assert_eq!(plugins.hub.render_modes.learned(), 1, "no second crash");

    let next_session = RenderModes::default();

    next_session.keep_in(memory.clone());
    assert!(!next_session.offline_allowed(OFFLINE_CRASH, &source.file));

    let later = std::time::SystemTime::now() + Duration::from_secs(5);

    std::fs::File::options()
        .write(true)
        .open(&file)
        .and_then(|handle| handle.set_modified(later))
        .expect("touch");
    assert!(next_session.offline_allowed(OFFLINE_CRASH, &source.file));

    let _ = std::fs::remove_dir_all(scratch("render-modes"));
}

#[test]
fn a_crash_in_both_render_modes_is_not_remembered() {
    let plugins = context("both-modes");
    let crashing = plan(
        vec![track("plugin", clap(CRASH, &[]), 0.0, Vec::new())],
        vec![note("plugin", 0, 1, 0, true)],
        48_000,
    );
    let rendered = plugins
        .hub
        .render_modes
        .retrying(|| offline(&crashing, &plugins, &AtomicBool::new(false)));
    let file = artifacts().1.to_string_lossy().into_owned();

    assert!(matches!(rendered, Err(OfflineError::Failed(_))));
    assert_eq!(plugins.hub.render_modes.learned(), 1, "tried once more");
    assert!(plugins.hub.render_modes.offline_allowed(CRASH, &file));
}

#[test]
fn a_stem_whose_plugin_crashed_offline_is_measured_again() {
    use nodaw_dsp::analysis::stem_batch::{StemAnalysisItem, StemAnalysisRequest, StemWindow};

    let plugins = context("stem-render-modes");
    let stem = plan(
        vec![track("crash", clap(OFFLINE_CRASH, &[]), 0.0, Vec::new())],
        vec![
            note("crash", 0, 1, 60, true),
            note("crash", 24_000, 1, 60, false),
        ],
        48_000,
    );
    let request = StemAnalysisRequest {
        stems: vec![StemAnalysisItem {
            key: "crash".into(),
            plan: stem,
            windows: vec![StemWindow {
                from_frame: 0,
                to_frame: 48_000,
            }],
        }],
    };
    let results = crate::commands::stem_analysis::analyze_with_plugins(
        &request,
        &factories(&plugins, Mode::Offline),
        &plugins.hub.render_modes,
        &std::sync::atomic::AtomicBool::new(false),
    )
    .expect("batch");

    assert_eq!(
        plugins.hub.render_modes.learned(),
        1,
        "learned from the crash"
    );
    assert_eq!(results.len(), 1);
    assert!(results[0].error.is_none(), "{:?}", results[0].error);
    assert!(results[0].metrics.is_some());
}

#[test]
fn plugin_sounds_are_measured_and_controls_checked_for_audibility() {
    use super::measure::{audibility, describe, Probe, SoundSource};

    let plugins = context("measure");
    let source = SoundSource {
        plugin_id: TONE.into(),
        file: artifacts().1.to_string_lossy().into_owned(),
        state_ref: None,
        origin: Some(nodaw_dsp::plugin::ClapPresetRef {
            file: None,
            key: Some("loud".into()),
        }),
        params: Default::default(),
    };
    let described = describe(&plugins, &source, &AtomicBool::new(false)).expect("describe");

    assert!(
        described.lufs.is_some_and(|lufs| lufs > -20.0),
        "{described:?}"
    );
    assert!(
        described.attack_ms <= 20.0 && described.sustain_db > -1.0,
        "a held constant tone: {described:?}"
    );

    let probes = [
        Probe {
            id: PARAM_ID,
            min: 0.1,
            max: 1.0,
        },
        Probe {
            id: 77,
            min: 0.0,
            max: 1.0,
        },
    ];
    let results =
        audibility(&plugins, &source, &probes, &AtomicBool::new(false)).expect("audibility");

    assert!(
        results[0].audible,
        "the level moves the sound: {:?}",
        results[0]
    );
    assert!(
        !results[1].audible,
        "an unknown parameter does not: {:?}",
        results[1]
    );
    assert_eq!(plugins.hub.spawned(), 2);
    assert_eq!(plugins.hub.warm.idle(), 0);
}

#[test]
fn plugin_effects_are_measured_against_the_dry_test_mix() {
    use super::effect_measure::describe_effect;
    use super::measure::SoundSource;

    let plugins = context("measure-effect");
    let source = |gain: f64| SoundSource {
        plugin_id: GAIN.into(),
        file: artifacts().1.to_string_lossy().into_owned(),
        state_ref: None,
        origin: None,
        params: [(PARAM_ID.to_string(), gain)].into_iter().collect(),
    };
    let quarter =
        describe_effect(&plugins, &source(0.25), &AtomicBool::new(false)).expect("measured");

    assert!(
        quarter
            .level_db
            .is_some_and(|level| (level + 12.04).abs() < 0.3),
        "{quarter:?}"
    );
    assert!(quarter.brightness_octaves.abs() < 0.02, "{quarter:?}");
    assert!(quarter.crest_db.abs() < 0.1, "{quarter:?}");
    assert!(quarter.compression_db.abs() < 0.1, "{quarter:?}");
    assert!(quarter.width.abs() < 0.01, "{quarter:?}");
    assert!(quarter.harmonics_db.abs() < 1.0, "{quarter:?}");
    assert!(quarter.tail_db.abs() < 1.0, "{quarter:?}");

    let unity = describe_effect(&plugins, &source(1.0), &AtomicBool::new(false)).expect("measured");

    assert!(
        unity.level_db.is_some_and(|level| level.abs() < 0.3),
        "{unity:?}"
    );

    let silent =
        describe_effect(&plugins, &source(0.0), &AtomicBool::new(false)).expect("measured");

    assert_eq!(silent.level_db, None, "{silent:?}");
    assert_eq!(
        plugins.hub.warm.idle(),
        0,
        "a measurement leaves no warm instance behind"
    );
}

#[test]
#[ignore = "needs effect plugins installed on the machine"]
fn manual_effects_describe_what_they_do() {
    use super::effect_measure::describe_effect;
    use super::measure::SoundSource;

    let Ok(list) = std::env::var("NODAW_MANUAL_EFFECTS") else {
        return;
    };
    let plugins = context("manual-effects");

    for entry in list.split(';').filter(|entry| !entry.is_empty()) {
        let mut parts = entry.split('|');
        let (Some(id), Some(file)) = (parts.next(), parts.next()) else {
            panic!("<plugin id>|<file>[|<param id>=<value>,…]");
        };
        let params = parts
            .next()
            .unwrap_or("")
            .split(',')
            .filter_map(|pair| pair.split_once('='))
            .map(|(param, value)| (param.to_string(), value.parse().expect("a number")))
            .collect();
        let source = SoundSource {
            plugin_id: id.into(),
            file: file.into(),
            state_ref: None,
            origin: None,
            params,
        };

        eprintln!(
            "{id}: {:?}",
            describe_effect(&plugins, &source, &AtomicBool::new(false))
        );
    }
}

#[test]
fn a_cancelled_measurement_stops_while_the_plugin_hangs() {
    use super::measure::{describe, SoundSource};

    let plugins = context("measure-cancel");
    let source = SoundSource {
        plugin_id: TONE.into(),
        file: artifacts().1.to_string_lossy().into_owned(),
        state_ref: None,
        origin: None,
        params: [(PARAM_ID.to_string(), nodaw_clap_fixtures::HANGS_AT)]
            .into_iter()
            .collect(),
    };
    let cancel = Arc::new(AtomicBool::new(false));
    let flag = cancel.clone();
    let canceller = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        flag.store(true, std::sync::atomic::Ordering::Relaxed);
    });
    let started = std::time::Instant::now();

    let described = describe(&plugins, &source, &cancel);

    assert!(described.is_err(), "{described:?}");
    assert!(
        started.elapsed() < std::time::Duration::from_secs(5),
        "returned after {:?}",
        started.elapsed()
    );
    canceller.join().expect("canceller");
}

#[test]
fn an_editor_capture_keeps_the_running_instance() {
    use super::editors::{capture_live, close_editor, open_editor, snapshot_live};
    use super::events::{set_sink, PluginEvent};

    static EVENTS: std::sync::Mutex<Vec<PluginEvent>> = std::sync::Mutex::new(Vec::new());

    set_sink(|event| EVENTS.lock().expect("events").push(event));

    let plugins = context("editor");
    let song = plan(
        vec![track("plugin", clap(CALLBACKS, &[]), 0.0, Vec::new())],
        vec![note("plugin", 0, 1, 60, true)],
        48_000 * 60,
    );
    let mut engine =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("engine");

    play(&mut engine, 10);

    assert!(open_editor(&plugins.hub, "missing", "t").is_err());
    assert!(
        open_editor(&plugins.hub, "track:plugin", "plugin — Callbacks").expect("open"),
        "the fixture floats its editor"
    );

    let instance = plugins.hub.telemetry()[0].instance;
    let send = |command: FixtureCommand| {
        plugins
            .hub
            .set_param(instance, COMMAND_ID, f64::from(command as u32))
            .expect("command");
    };
    let original = plugins.hub.instances()[0].desired(&[]);

    send(FixtureCommand::Flush);
    assert!(wait_for(|| {
        play(&mut engine, 1);

        let changed = !plugins.hub.instances()[0]
            .edits
            .lock()
            .expect("edits")
            .params
            .is_empty();

        changed
    }));

    let snapshot = snapshot_live(&plugins.hub, "track:plugin").expect("snapshot");

    assert!(plugins
        .hub
        .states()
        .get(&snapshot.state_sha256.expect("a state"))
        .is_some());

    let clean = capture_live(&plugins.hub, "track:plugin", false).expect("clean capture");

    assert!(clean.state_sha256.is_none() && clean.changed.contains(&PARAM_ID));
    assert_eq!(plugins.hub.instances()[0].desired(&[]), original);

    send(FixtureCommand::Flush);
    assert!(wait_for(|| {
        play(&mut engine, 1);

        let flushed = !plugins.hub.instances()[0]
            .edits
            .lock()
            .expect("edits")
            .params
            .is_empty();

        flushed
    }));
    send(FixtureCommand::Dirty);

    assert!(wait_for(|| {
        play(&mut engine, 1);

        let edits = plugins.hub.instances()[0]
            .edits
            .lock()
            .expect("edits")
            .state;

        edits
    }));

    let captured = capture_live(&plugins.hub, "track:plugin", false).expect("capture");
    let sha = captured.state_sha256.clone().expect("a new state");

    assert!(
        captured.changed.contains(&PARAM_ID),
        "{:?}",
        captured.changed
    );
    assert!(captured
        .params
        .iter()
        .any(|param| param.id == PARAM_ID && param.value == 0.75));
    assert!(plugins.hub.states().get(&sha).is_some());
    assert!(capture_live(&plugins.hub, "track:plugin", true)
        .expect("closing capture")
        .state_sha256
        .is_none());
    assert!(EVENTS
        .lock()
        .expect("events")
        .contains(&PluginEvent::Edited {
            node: "track:plugin".into()
        }));

    let mut params = clap_params(CALLBACKS, &[(PARAM_ID, 0.75)]);

    params["stateRef"] = serde_json::json!(sha);

    let captured_song = plan(
        vec![track(
            "plugin",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        vec![note("plugin", 0, 1, 60, true)],
        48_000 * 60,
    );
    let _next = Engine::with_factories(
        &captured_song,
        OutputMode::Export,
        factories(&plugins, Mode::Live),
    )
    .expect("next plan");

    assert_eq!(plugins.hub.instances().len(), 1, "no new helper");
    assert!(plugins.hub.instances()[0]
        .editor_open
        .load(std::sync::atomic::Ordering::Acquire));

    close_editor(&plugins.hub, "track:plugin").expect("close");
    assert!(!plugins.hub.instances()[0]
        .editor_open
        .load(std::sync::atomic::Ordering::Acquire));
}

#[test]
fn a_file_that_never_scanned_still_reports_why() {
    let folder = scratch("broken-catalog");
    let cache = scratch("broken-catalog-cache");

    std::fs::create_dir_all(&folder).expect("folder");
    std::fs::write(folder.join("broken.clap"), b"not a plugin").expect("broken file");

    let reports = super::reports(
        &artifacts().0,
        &cache,
        std::slice::from_ref(&folder),
        &|_, _| {},
    );
    let report = reports.first().expect("the broken file is reported");

    assert!(report.plugins.is_empty());
    assert!(report.error.is_some(), "{report:?}");

    let _ = std::fs::remove_dir_all(folder);
    let _ = std::fs::remove_dir_all(cache);
}

#[cfg(any(target_os = "linux", windows))]
fn vst3_bundle() -> PathBuf {
    let profile = artifacts().1.parent().expect("profile").to_path_buf();
    let name = format!(
        "{}nodaw_vst3_fixtures{}",
        std::env::consts::DLL_PREFIX,
        std::env::consts::DLL_SUFFIX
    );

    if !newest(&profile, &name).exists() {
        let status = std::process::Command::new(env!("CARGO"))
            .args(["build", "-p", "nodaw-vst3-fixtures"])
            .status()
            .expect("cargo");

        assert!(status.success(), "building the VST3 fixtures failed");
    }

    let bundle = scratch("vst3").join("NoDAW Fixtures.vst3");
    let binary = if cfg!(windows) {
        bundle.join("Contents/x86_64-win/NoDAW Fixtures.vst3")
    } else {
        bundle.join("Contents/x86_64-linux/NoDAW Fixtures.so")
    };

    std::fs::create_dir_all(binary.parent().expect("folder")).expect("bundle");
    std::fs::copy(newest(&profile, &name), &binary).expect("copy");

    bundle
}

#[cfg(any(target_os = "linux", windows))]
#[test]
fn a_vst3_instrument_plays_through_the_same_proxies() {
    let plugins = context("vst3-proxy");
    let mut params = clap_params(
        nodaw_vst3_fixtures::TONE_ID,
        &[(nodaw_vst3_fixtures::LEVEL, 0.25)],
    );

    params["file"] = serde_json::json!(vst3_bundle().to_string_lossy());

    let instrument = InstrumentPlan {
        kind: "clap".into(),
        gain_db: 0.0,
        params,
    };
    let rendered = render(
        &plan(
            vec![track("plugin", instrument, 0.0, Vec::new())],
            vec![
                note("plugin", 4_800, 1, 60, true),
                note("plugin", 9_600, 1, 60, false),
            ],
            19_200,
        ),
        &plugins,
    );
    let start = onset(&rendered, 0).expect("the VST3 tone sounds");

    assert!((4_800..4_900).contains(&start), "onset {start}");
    assert!(peak(&rendered) > 0.05, "peak {}", peak(&rendered));
}

#[test]
fn a_sampler_loading_in_the_background_settles_before_an_offline_render() {
    let plugins = context("settle-offline");
    let song = plan(
        vec![track("slow", clap(SLOW_LOADER, &[]), 0.0, Vec::new())],
        vec![
            note("slow", 0, 1, 60, true),
            note("slow", 4_800, 1, 60, false),
        ],
        9_600,
    );
    let started = Instant::now();
    let output = render(&song, &plugins);

    assert!(
        started.elapsed() >= Duration::from_millis(SLOW_LOAD_MS - 200),
        "the render waited for the samples"
    );
    assert_eq!(
        onset(&output, 0),
        Some(0),
        "the first note is there, on its frame"
    );
    assert!(peak(&output[..4_800 * 2]) > 0.2);
    assert!(!plugins.hub.telemetry().iter().any(|line| line.loading));

    let unsettled = context("settle-off");

    unsettled.hub.set_settle(
        serde_json::from_value(serde_json::json!({ SLOW_LOADER: "off" })).expect("settings"),
    );

    assert_eq!(
        onset(&render(&song, &unsettled), 0),
        None,
        "without settling the note falls into the loading"
    );

    let started = Instant::now();
    let quick = plan(
        vec![track("tone", clap(TONE, &[]), 0.0, Vec::new())],
        vec![
            note("tone", 0, 1, 60, true),
            note("tone", 4_800, 1, 60, false),
        ],
        9_600,
    );

    assert_eq!(onset(&render(&quick, &plugins), 0), Some(0));
    assert!(
        started.elapsed() < Duration::from_secs(3),
        "{:?}",
        started.elapsed()
    );
}

#[cfg(any(target_os = "linux", windows))]
#[test]
fn a_settle_hears_none_of_its_probes() {
    let plugins = context("settle-silent");
    let vst3 = {
        let mut params = clap_params(nodaw_vst3_fixtures::TONE_ID, &[]);

        params["file"] = serde_json::json!(vst3_bundle().to_string_lossy());

        InstrumentPlan {
            kind: "clap".into(),
            gain_db: 0.0,
            params,
        }
    };

    for instrument in [clap(TONE, &[]), clap(SLOW_LOADER, &[]), vst3] {
        let kind = instrument.params["pluginId"].clone();
        let silent = plan(
            vec![track("plugin", instrument, 0.0, Vec::new())],
            Vec::new(),
            24_000,
        );

        assert!(
            peak(&render(&silent, &plugins)) < 1e-6,
            "{kind}: an empty song stays silent after the settle"
        );
    }
}

#[test]
fn a_settle_ends_at_its_maximum_and_when_the_render_is_cancelled() {
    use super::measure::{describe, SoundSource};

    let bounded = context("settle-max");

    bounded.hub.set_settle(
        serde_json::from_value(serde_json::json!({ SLOW_LOADER: 1 })).expect("settings"),
    );

    let song = plan(
        vec![track("slow", clap(SLOW_LOADER, &[]), 0.0, Vec::new())],
        vec![
            note("slow", 0, 1, 60, true),
            note("slow", 2_400, 1, 60, false),
        ],
        4_800,
    );

    assert_eq!(onset(&render(&song, &bounded), 0), None);

    let plugins = context("settle-cancel");
    let source = SoundSource {
        plugin_id: SLOW_LOADER.into(),
        file: artifacts().1.to_string_lossy().into_owned(),
        state_ref: None,
        origin: None,
        params: Default::default(),
    };
    let cancel = Arc::new(AtomicBool::new(false));
    let flag = cancel.clone();
    let canceller = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        flag.store(true, Ordering::Relaxed);
    });
    let started = Instant::now();
    let _ = describe(&plugins, &source, &cancel);

    assert!(
        started.elapsed() < Duration::from_millis(SLOW_LOAD_MS - 300),
        "returned after {:?}",
        started.elapsed()
    );
    canceller.join().expect("canceller");
}

#[test]
fn a_live_plugin_that_loads_nothing_is_never_resynced() {
    let plugins = context("settle-live-plain");
    let song = plan(
        vec![track("tone", clap(TONE, &[]), 0.0, Vec::new())],
        vec![
            note("tone", 0, 1, 60, true),
            note("tone", 960_000, 1, 60, false),
        ],
        960_000,
    );
    let mut engine =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("engine");

    engine.seek(0);

    let deadline = Instant::now() + Duration::from_secs(2);

    while Instant::now() < deadline {
        play(&mut engine, 10);
        assert!(!plugins.hub.telemetry()[0].loading);
    }

    let instance = &plugins.hub.instances()[0];

    assert!(!instance.health.settling.load(Ordering::Acquire));
    assert_eq!(instance.health.resyncs.load(Ordering::Relaxed), 0);
}

#[test]
fn a_live_sampler_shows_its_loading_and_chases_held_notes_once_ready() {
    let plugins = context("settle-live");
    let song = plan(
        vec![track("slow", clap(SLOW_LOADER, &[]), 0.0, Vec::new())],
        vec![
            note("slow", 0, 1, 60, true),
            note("slow", 960_000, 1, 60, false),
        ],
        960_000,
    );
    let mut engine =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("engine");

    engine.seek(0);

    assert!(play(&mut engine, 20) < 1e-6);
    assert!(
        wait_for(|| plugins
            .hub
            .telemetry()
            .first()
            .is_some_and(|line| line.loading)),
        "telemetry says it is loading"
    );

    let deadline = Instant::now() + Duration::from_secs(8);
    let mut sounding = false;

    while Instant::now() < deadline && !sounding {
        sounding = play(&mut engine, 10) > 0.2;
    }

    assert!(
        sounding,
        "the held note was chased once the plugin was ready"
    );
    assert!(!plugins.hub.telemetry()[0].loading);
    assert_eq!(
        plugins.hub.instances()[0]
            .health
            .resyncs
            .load(Ordering::Relaxed),
        1
    );
}

#[cfg(any(target_os = "linux", windows))]
#[test]
fn plugin_articulations_switch_by_raw_midi_and_route_notes_to_their_channel() {
    let plugins = context("vst3-articulations");
    let mut params = clap_params(
        nodaw_vst3_fixtures::TONE_ID,
        &[(nodaw_vst3_fixtures::LEVEL, 0.5)],
    );

    params["file"] = serde_json::json!(vst3_bundle().to_string_lossy());
    params["noteChannels"] = serde_json::json!([0, 1]);

    let instrument = InstrumentPlan {
        kind: "clap".into(),
        gain_db: 0.0,
        params,
    };
    let midi = |frame: u64, status: u8, data1: u8| PlanEvent {
        frame,
        kind: PlanEventKind::Midi {
            track: "plugin".into(),
            status,
            data1,
            data2: 100,
        },
    };
    let mut routed = note("plugin", 14_400, 3, 60, true);

    if let PlanEventKind::NoteOn { articulation, .. } = &mut routed.kind {
        *articulation = Some(Articulation::Custom(1));
    }

    let rendered = render(
        &plan(
            vec![track("plugin", instrument, 0.0, Vec::new())],
            vec![
                midi(4_700, 0x90, 25),
                midi(4_701, 0x80, 25),
                note("plugin", 4_800, 1, 60, true),
                note("plugin", 9_000, 1, 60, false),
                midi(9_500, 0x90, 24),
                midi(9_501, 0x80, 24),
                note("plugin", 9_600, 2, 60, true),
                note("plugin", 13_800, 2, 60, false),
                routed,
                note("plugin", 18_000, 3, 60, false),
            ],
            24_000,
        ),
        &plugins,
    );
    let level = |from: usize| peak(&rendered[from * 2..(from + 2_000) * 2]);

    let sustain = level(11_000);

    assert!(sustain > 0.3, "sustain {sustain}");
    assert!(
        (level(6_000) / sustain - 0.25).abs() < 0.01,
        "palm mute {}",
        level(6_000)
    );
    assert!(
        (level(15_500) / sustain - 0.25).abs() < 0.01,
        "the second channel {}",
        level(15_500)
    );
}

#[cfg(feature = "windows-plugin-bridge")]
#[test]
#[ignore]
fn manual_yabridge_capture_and_probe() {
    let (Ok(file), Ok(id)) = (
        std::env::var("NODAW_MANUAL_YABRIDGE"),
        std::env::var("NODAW_MANUAL_YABRIDGE_ID"),
    ) else {
        return;
    };
    let plugins = context("manual-yabridge");
    let started = Instant::now();
    let captured = super::capture(
        &plugins.hub,
        &super::CaptureRequest {
            plugin_id: id.clone(),
            file: file.clone(),
            state_ref: None,
            origin: None,
            params: Default::default(),
            texts: Default::default(),
        },
    )
    .expect("capture");

    eprintln!(
        "capture {:?}, {} parameters",
        started.elapsed(),
        captured.params.len()
    );

    let param = captured
        .infos
        .iter()
        .find(|info| info.automatable && !info.hidden && info.max > info.min)
        .expect("a parameter");
    let started = Instant::now();
    let probed = super::audibility(
        &plugins,
        &super::SoundSource {
            plugin_id: id.clone(),
            file: file.clone(),
            state_ref: captured.state_sha256.clone(),
            origin: None,
            params: Default::default(),
        },
        &[super::Probe {
            id: param.id,
            min: param.min,
            max: param.max,
        }],
        &AtomicBool::new(false),
    );

    eprintln!("probe {:?}: {probed:?}", started.elapsed());
    probed.expect("probe");

    let mut params = clap_params(&id, &[]);

    params["file"] = serde_json::json!(file);

    let song = plan(
        vec![track(
            "plugin",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        Vec::new(),
        48_000 * 60,
    );
    let mut engine =
        Engine::with_factories(&song, OutputMode::Export, factories(&plugins, Mode::Live))
            .expect("engine");

    engine.seek(0);
    play(&mut engine, 4);

    let started = Instant::now();
    let opened = super::editors::open_editor(&plugins.hub, "track:plugin", "manual");

    eprintln!("editor {:?}: {opened:?}", started.elapsed());
    opened.expect("editor");
    std::thread::sleep(Duration::from_secs(3));
    super::editors::close_editor(&plugins.hub, "track:plugin").expect("close");
}

fn running_ids(plugins: &Plugins) -> Vec<u64> {
    let mut ids: Vec<u64> = plugins
        .hub
        .instances()
        .iter()
        .map(|instance| instance.id)
        .collect();

    ids.sort_unstable();
    ids
}

#[test]
fn offline_renders_reuse_warm_instances_and_sound_the_same() {
    let plugins = context("warm-reuse");
    let song = |cutoff: f64| {
        plan(
            vec![track(
                "tone",
                clap(TONE, &[(PARAM_ID, cutoff)]),
                0.0,
                Vec::new(),
            )],
            vec![
                note("tone", 0, 1, 60, true),
                note("tone", 4_800, 1, 60, false),
            ],
            9_600,
        )
    };

    let first = render(&song(0.5), &plugins);
    let started = running_ids(&plugins);

    assert_eq!(
        plugins.hub.warm.idle(),
        1,
        "the render's instance stays warm"
    );

    let second = render(&song(0.5), &plugins);

    assert_eq!(
        running_ids(&plugins),
        started,
        "the second render started no helper"
    );
    assert_eq!(first, second, "a reused instance renders like a fresh one");

    let moved = render(&song(0.25), &plugins);

    assert_eq!(running_ids(&plugins), started);
    assert_eq!(
        moved,
        render(&song(0.25), &context("warm-fresh")),
        "the moved parameter applies"
    );
    assert_eq!(
        render(&song(0.5), &plugins),
        first,
        "and the plan's value comes back"
    );
}

#[test]
fn a_crashed_warm_instance_is_never_reused() {
    let plugins = context("warm-crash");
    let crashing = plan(
        vec![track("plugin", clap(CRASH, &[]), 0.0, Vec::new())],
        vec![
            note("plugin", 0, 1, 60, true),
            note("plugin", 4_800, 2, 0, true),
        ],
        9_600,
    );
    let calm = plan(
        vec![track("plugin", clap(CRASH, &[]), 0.0, Vec::new())],
        vec![note("plugin", 0, 1, 60, true)],
        9_600,
    );

    assert!(offline(&crashing, &plugins, &AtomicBool::new(false)).is_err());

    let crashed = running_ids(&plugins);
    let output = render(&calm, &plugins);

    assert!(peak(&output) > 0.05, "a fresh helper plays");
    assert!(
        running_ids(&plugins).iter().all(|id| !crashed.contains(id)) || crashed.is_empty(),
        "the crashed instance was not handed out"
    );
}

#[test]
fn offline_plugin_tracks_settle_side_by_side() {
    let plugins = context("warm-parallel");
    let tracks = (0..3)
        .map(|index| {
            track(
                &format!("slow{index}"),
                clap(SLOW_LOADER, &[]),
                0.0,
                Vec::new(),
            )
        })
        .collect();
    let events = (0..3)
        .flat_map(|index| {
            let id = format!("slow{index}");

            [note(&id, 0, 1, 60, true), note(&id, 4_800, 1, 60, false)]
        })
        .collect();
    let song = plan(tracks, events, 9_600);
    let started = Instant::now();
    let output = render(&song, &plugins);
    let elapsed = started.elapsed();

    assert_eq!(
        onset(&output, 0),
        Some(0),
        "every sampler settled before its first note"
    );
    assert!(
        elapsed < Duration::from_millis(SLOW_LOAD_MS * 2),
        "three samplers took {elapsed:?}"
    );

    let started = Instant::now();

    assert_eq!(render(&song, &plugins), output);
    assert!(
        started.elapsed() < Duration::from_millis(SLOW_LOAD_MS / 2),
        "the warm render took {:?}",
        started.elapsed()
    );
}

#[test]
fn a_warm_instance_outlives_the_thread_that_started_it() {
    let plugins = Arc::new(context("warm-thread"));
    let song = plan(
        vec![track("tone", clap(TONE, &[]), 0.0, Vec::new())],
        vec![
            note("tone", 0, 1, 60, true),
            note("tone", 4_800, 1, 60, false),
        ],
        9_600,
    );
    let first = {
        let (plugins, song) = (plugins.clone(), song.clone());

        std::thread::spawn(move || render(&song, &plugins))
            .join()
            .expect("worker")
    };

    std::thread::sleep(Duration::from_millis(200));

    assert_eq!(plugins.hub.warm.idle(), 1, "the instance is still alive");
    assert_eq!(render(&song, &plugins), first);
    assert_eq!(plugins.hub.spawned(), 1, "and it was reused");
}

#[cfg(any(target_os = "linux", windows))]
fn vst3_tone(bundle: &Path, latching: bool) -> InstrumentPlan {
    let mut params = clap_params(nodaw_vst3_fixtures::TONE_ID, &[]);

    params["file"] = serde_json::json!(bundle.to_string_lossy());

    if latching {
        params["latching"] = serde_json::json!(true);
    }

    InstrumentPlan {
        kind: "clap".into(),
        gain_db: 0.0,
        params,
    }
}

#[cfg(any(target_os = "linux", windows))]
#[test]
fn a_latched_articulation_never_reaches_the_next_render() {
    let plugins = context("warm-latch");
    let bundle = vst3_bundle();
    let vst3_tone = |latching: bool| vst3_tone(&bundle, latching);
    let plain = |instrument: InstrumentPlan| {
        plan(
            vec![track("tone", instrument, 0.0, Vec::new())],
            vec![
                note("tone", 0, 1, 60, true),
                note("tone", 4_800, 1, 60, false),
            ],
            9_600,
        )
    };
    let palm_muted = plan(
        vec![track("tone", vst3_tone(false), 0.0, Vec::new())],
        vec![
            note("tone", 0, 1, 25, true),
            note("tone", 1, 1, 25, false),
            note("tone", 4_800, 2, 60, true),
            note("tone", 9_600, 2, 60, false),
        ],
        14_400,
    );

    render(&palm_muted, &plugins);

    let spawned = plugins.hub.spawned();
    let after = render(&plain(vst3_tone(false)), &plugins);

    assert_eq!(
        plugins.hub.spawned(),
        spawned + 1,
        "the palm-muted instance was not reused"
    );
    assert_eq!(
        after,
        render(&plain(vst3_tone(false)), &context("warm-latch-fresh")),
        "the next song plays as from a fresh plugin"
    );

    render(&plain(vst3_tone(true)), &plugins);

    let spawned = plugins.hub.spawned();

    render(&plain(vst3_tone(true)), &plugins);
    assert_eq!(plugins.hub.spawned(), spawned + 1);
}

#[test]
fn controllers_keep_a_warm_instance_reusable() {
    let plugins = context("warm-controllers");
    let song = plan(
        vec![track("tone", clap(TONE, &[]), 0.0, Vec::new())],
        vec![
            PlanEvent {
                frame: 0,
                kind: PlanEventKind::Control {
                    track: "tone".into(),
                    controller: 64,
                    value: 127,
                },
            },
            note("tone", 0, 1, 60, true),
            note("tone", 4_800, 1, 60, false),
        ],
        9_600,
    );
    let first = render(&song, &plugins);
    let spawned = plugins.hub.spawned();

    assert_eq!(render(&song, &plugins), first);
    assert_eq!(plugins.hub.spawned(), spawned, "reused");
}

#[test]
#[ignore = "needs the sfizz VST3 installed on the machine"]
fn manual_sfizz_reads_the_state_nodaw_writes() {
    use base64::Engine as _;

    use super::capture::{capture, keyswitches, CaptureRequest};

    let bundle = std::env::var("NODAW_MANUAL_SFIZZ")
        .unwrap_or_else(|_| format!("{}/.vst3/sfizz.vst3", std::env::var("HOME").expect("HOME")));
    let root = tempfile::tempdir().expect("temp");
    let made = super::sfizz_sounds(
        &super::sfizz_sounds::tests::library(root.path()),
        None,
        &|_, _| {},
    )
    .expect("sounds");
    let sound = &made.sounds[0];
    let plugins = context("sfizz");

    plugins
        .hub
        .states()
        .register(&sound.state_sha256, sound.state.clone())
        .expect("register");

    let request = CaptureRequest {
        plugin_id: "vst3.E8FAB71815ED46E38B5983101E12993F".into(),
        file: bundle.clone(),
        state_ref: Some(sound.state_sha256.clone()),
        origin: None,
        params: Default::default(),
        texts: Default::default(),
    };
    let captured = capture(&plugins.hub, &request).expect("capture");
    let written = base64::engine::general_purpose::STANDARD
        .decode(captured.state_base64.expect("state"))
        .expect("base64");
    let listed = keyswitches(&plugins.hub, &request).expect("keyswitches");

    let separators = |bytes: Vec<u8>| -> Vec<u8> {
        bytes
            .into_iter()
            .map(|byte| if byte == b'\\' { b'/' } else { byte })
            .collect()
    };
    let ours = separators(
        nodaw_plugin_ipc::vst3_state::Chunks::decode(&sound.state)
            .expect("NDV3")
            .component,
    );
    let theirs = separators(
        nodaw_plugin_ipc::vst3_state::Chunks::decode(&written)
            .expect("NDV3")
            .component,
    );

    println!("keyswitches: {listed:?}");
    assert_eq!(
        theirs[..ours.len() - 4],
        ours[..ours.len() - 4],
        "sfizz writes the state back as NoDAW wrote it"
    );

    let params = serde_json::json!({
        "pluginId": request.plugin_id, "version": "1.2.3", "file": bundle, "params": {},
        "stateRef": sound.state_sha256,
    });
    let song = plan(
        vec![track(
            "bass",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        vec![
            note("bass", 0, 1, 45, true),
            note("bass", 24_000, 1, 45, false),
        ],
        48_000,
    );
    let rendered = render(&song, &plugins);

    println!("peak {:.3}", peak(&rendered));
    assert!(peak(&rendered) > 0.005, "the SFZ plays");
}

#[test]
#[ignore = "needs Odin 2 installed"]
fn manual_odin_capture_then_audibility() {
    use super::capture::{capture, CaptureRequest};

    let home = std::env::var("HOME").expect("HOME");
    let file = format!("{home}/.clap/Odin2.clap");
    let preset =
        format!("{home}/.local/share/odin2/Soundbanks/Factory Presets/Chiptune/Rect In Peace.odin");
    let plugins = context("odin");
    let origin = nodaw_dsp::plugin::ClapPresetRef {
        file: Some(preset),
        key: Some("state-file:juce-value-tree".into()),
    };
    let request = CaptureRequest {
        plugin_id: "com.thewavewarden.odin2".into(),
        file: file.clone(),
        state_ref: None,
        origin: Some(origin.clone()),
        params: Default::default(),
        texts: Default::default(),
    };
    let captured = capture(&plugins.hub, &request).expect("capture");

    let source = super::SoundSource {
        plugin_id: request.plugin_id.clone(),
        file,
        state_ref: captured.state_sha256.clone(),
        origin: Some(origin),
        params: Default::default(),
    };
    let ids: Vec<u32> = captured.infos.iter().take(3).map(|info| info.id).collect();
    let probes: Vec<super::Probe> = ids
        .iter()
        .map(|&id| super::Probe {
            id,
            min: 0.0,
            max: 1.0,
        })
        .collect();
    let results =
        super::audibility(&plugins, &source, &probes, &AtomicBool::new(false)).expect("audibility");

    assert!(captured.state_sha256.is_some());
    assert!(results.iter().any(|result| result.audible), "{results:?}");
}

#[test]
#[ignore = "needs u-he Diva installed"]
fn manual_diva_measures_in_the_realtime_render_mode() {
    use super::measure::{describe, SoundSource};

    let home = std::env::var("HOME").expect("HOME");
    let plugins = context("diva");
    let source = SoundSource {
        plugin_id: "com.u-he.Diva".into(),
        file: format!("{home}/.clap/u-he/Diva.clap"),
        state_ref: None,
        origin: Some(nodaw_dsp::plugin::ClapPresetRef {
            file: Some(format!(
                "{home}/.u-he/Diva/Presets/Diva/MK Bass In Tube.h2p"
            )),
            key: None,
        }),
        params: Default::default(),
    };
    let described = describe(&plugins, &source, &AtomicBool::new(false)).expect("describe");

    println!("{described:?}");
    assert_eq!(
        plugins.hub.render_modes.learned(),
        1,
        "learned from the crash"
    );
    assert!(described.lufs.is_some());
}

fn failing_helper() -> std::path::PathBuf {
    if cfg!(windows) {
        std::path::PathBuf::from(
            std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()),
        )
        .join("System32")
        .join("taskkill.exe")
    } else {
        std::path::PathBuf::from("/usr/bin/false")
    }
}

#[test]
#[ignore = "needs the sfizz VST3 and a looped-sustain SFZ sound"]
fn manual_sfizz_realtime_render_starts_silent() {
    sfizz_looped_render_starts_silent(true);
}

#[test]
#[ignore = "needs the sfizz VST3 and a looped-sustain SFZ sound"]
fn manual_sfizz_offline_render_starts_silent() {
    sfizz_looped_render_starts_silent(false);
}

fn sfizz_looped_render_starts_silent(realtime: bool) {
    let bundle = std::env::var("NODAW_MANUAL_SFIZZ").expect("NODAW_MANUAL_SFIZZ");
    let path = std::env::var("NODAW_MANUAL_SFIZZ_STATE").expect("NODAW_MANUAL_SFIZZ_STATE");
    let sha256 = Path::new(&path)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .expect("the state file is named by its sha256")
        .to_string();
    let plugin_id = "vst3.E8FAB71815ED46E38B5983101E12993F";
    let plugins = context("sfizz-realtime");

    plugins
        .hub
        .states()
        .register(&sha256, std::fs::read(&path).expect("state"))
        .expect("register");

    if realtime {
        plugins.hub.render_modes.learn(plugin_id, &bundle);
    }

    let params = serde_json::json!({
        "pluginId": plugin_id, "version": "1.2.3", "file": bundle, "params": {},
        "stateRef": sha256,
    });
    let song = plan(
        vec![track(
            "choir",
            InstrumentPlan {
                kind: "clap".into(),
                gain_db: 0.0,
                params,
            },
            0.0,
            Vec::new(),
        )],
        vec![
            note("choir", 192_000, 1, 72, true),
            note("choir", 240_000, 1, 72, false),
        ],
        336_000,
    );
    let rendered = render(&song, &plugins);

    println!(
        "before the note {:.4}, the note {:.4}",
        peak(&rendered[..192_000 * 2]),
        peak(&rendered[192_000 * 2..])
    );

    assert!(
        peak(&rendered[..192_000 * 2]) < 1.0e-3,
        "nothing heard before the note"
    );
    assert!(peak(&rendered[192_000 * 2..]) > 0.05, "the note plays");
}

#[test]
#[ignore = "needs the named plugin installed"]
fn manual_describe_a_plugin_sound() {
    use super::measure::{describe, SoundSource};

    let spec = std::env::var("NODAW_MANUAL_DESCRIBE").expect("NODAW_MANUAL_DESCRIBE");
    let parts: Vec<&str> = spec.split('|').collect();
    let text = |index: usize| {
        parts
            .get(index)
            .filter(|part| !part.is_empty())
            .map(|part| (*part).to_string())
    };
    let plugins = context("describe");

    if std::env::var_os("NODAW_MANUAL_NO_SETTLE").is_some() {
        plugins.hub.set_settle(std::collections::HashMap::from([(
            parts[0].to_string(),
            super::settle::SettleSetting::Named(super::settle::SettleName::Off),
        )]));
    }

    let source = SoundSource {
        plugin_id: parts[0].into(),
        file: parts[1].into(),
        state_ref: None,
        origin: (text(2).is_some() || text(3).is_some()).then(|| {
            nodaw_dsp::plugin::ClapPresetRef {
                file: text(3),
                key: text(2),
            }
        }),
        params: Default::default(),
    };
    let described = describe(&plugins, &source, &AtomicBool::new(false)).expect("describe");

    println!("{described:?}");
    assert!(described.lufs.is_some(), "the sound measured silent");
}
