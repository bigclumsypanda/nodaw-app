use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::synth::{synth_plan, SynthParams};
use nodaw_dsp::traits::EngineFactories;

use super::*;
use crate::plugin_host::{wrap, FrozenStore, Mode, Plugins};

const SECOND: u64 = 48_000;

fn plan(notes: &[(u64, u64, u8)]) -> RenderPlan {
    let mut events = Vec::new();

    for (id, (on, off, pitch)) in notes.iter().enumerate() {
        events.push(PlanEvent {
            frame: *on,
            kind: PlanEventKind::NoteOn {
                track: "keys".into(),
                id: id as u64,
                pitch: *pitch,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        });
        events.push(PlanEvent {
            frame: *off,
            kind: PlanEventKind::NoteOff {
                track: "keys".into(),
                id: id as u64,
                pitch: *pitch,
            },
        });
    }

    events.sort_by_key(|event| event.frame);

    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 8 * SECOND,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "keys".into(),
            instrument: synth_plan(SynthParams::default(), -6.0),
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
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "render-ahead".into(),
    }
}

fn key(seed: u8) -> String {
    format!("{seed:02x}").repeat(32)
}

fn request(plan: RenderPlan, stem: u8, sections: [u8; 2]) -> BounceRequest {
    BounceRequest {
        key: key(stem),
        regions: vec![
            BounceRegion {
                key: key(sections[0]),
                from_frame: 0,
                to_frame: 4 * SECOND,
            },
            BounceRegion {
                key: key(sections[1]),
                from_frame: 4 * SECOND,
                to_frame: 8 * SECOND,
            },
        ],
        plan,
        pre_roll_frames: super::PRE_ROLL_FRAMES,
    }
}

fn continuous(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::with_factories(plan, OutputMode::Export, EngineFactories::default())
        .expect("engine");
    let mut tap = TrackTap {
        samples: Vec::new(),
    };
    let mut output = vec![0.0f32; frames * 2];

    engine.process_with_stems(&mut output, &mut tap);

    tap.samples
}

fn peak_difference(left: &[f32], right: &[f32]) -> f32 {
    left.iter()
        .zip(right)
        .map(|(left, right)| (left - right).abs())
        .fold(0.0, f32::max)
}

#[test]
fn sections_join_into_the_track_and_an_edit_renders_only_its_section() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let cancel = AtomicBool::new(false);
    let song = plan(&[(SECOND / 5, SECOND, 60), (5 * SECOND, 6 * SECOND, 67)]);
    let first = bounce(
        &request(song.clone(), 1, [2, 3]),
        EngineFactories::default(),
        &store,
        &cancel,
    )
    .expect("bounce");

    assert_eq!((first.rendered, first.reused), (2, 0));
    assert!(
        first.frames > 8 * SECOND && first.frames < 8 * SECOND + 10 * SECOND,
        "{}",
        first.frames
    );

    let stem = read(&store.stems.file(&key(1))).expect("stem");
    let reference = continuous(&song, first.frames as usize);

    assert_eq!(stem.len(), reference.len());
    assert!(
        stem.iter().any(|sample| sample.abs() > 0.05),
        "the stem plays the chords"
    );
    assert!(
        peak_difference(&stem, &reference) < 1.0e-4,
        "{}",
        peak_difference(&stem, &reference)
    );

    let edited = plan(&[(SECOND / 5, SECOND, 60), (5 * SECOND, 6 * SECOND, 64)]);
    let second = bounce(
        &request(edited.clone(), 4, [2, 5]),
        EngineFactories::default(),
        &store,
        &cancel,
    )
    .expect("bounce");

    assert_eq!((second.rendered, second.reused), (1, 1));

    let stem = read(&store.stems.file(&key(4))).expect("stem");

    assert!(peak_difference(&stem, &continuous(&edited, stem.len() / 2)) < 1.0e-4);

    let again = bounce(
        &request(edited, 4, [2, 5]),
        EngineFactories::default(),
        &store,
        &cancel,
    )
    .expect("cached");

    assert_eq!((again.rendered, again.reused), (0, 2));

    let plugins = Plugins {
        hub: crate::plugin_host::hub(),
        frozen: Arc::new(FrozenStore::new(folder.path())),
        takes: Arc::new(FrozenStore::takes(folder.path())),
        bounced: Arc::new(store),
    };
    let mut prepared = plan(&[]);

    prepared.tracks[0].instrument = InstrumentPlan {
        kind: "stem".into(),
        gain_db: 0.0,
        params: serde_json::json!({ "path": second.path }),
    };

    let mut engine = Engine::with_factories(
        &prepared,
        OutputMode::Export,
        wrap(EngineFactories::default(), &plugins, Mode::Live),
    )
    .expect("engine");
    let mut tap = TrackTap {
        samples: Vec::new(),
    };
    let mut output = vec![0.0f32; 2 * SECOND as usize];

    engine.seek(4 * SECOND);
    engine.process_with_stems(&mut output, &mut tap);

    let from = 4 * SECOND as usize * 2;

    assert_eq!(tap.samples, stem[from..from + tap.samples.len()]);
}

#[test]
fn a_prepared_track_plays_through_its_live_mix_as_the_live_track() {
    let folder = tempfile::tempdir().expect("temp");
    let plugins = Plugins {
        hub: crate::plugin_host::hub(),
        frozen: Arc::new(FrozenStore::new(folder.path())),
        takes: Arc::new(FrozenStore::takes(folder.path())),
        bounced: Arc::new(BounceStore::new(folder.path())),
    };
    let insert = |kind: &str, params: serde_json::Value| InsertPlan {
        kind: kind.into(),
        params,
    };
    let saturation = insert(
        "saturation",
        serde_json::json!({ "driveDb": 12.0, "tone": 0.2, "mix": 1.0 }),
    );
    let clip = insert(
        "softClip",
        serde_json::json!({ "ceilingDb": -6.0, "kneeDb": 3.0 }),
    );
    let mut live = plan(&[(SECOND / 5, SECOND, 60), (5 * SECOND, 6 * SECOND, 67)]);

    live.tracks[0].pan = 0.5;
    live.tracks[0].gain_db = -3.0;
    live.tracks[0].inserts = vec![saturation.clone(), clip.clone()];

    let mut stem_plan = live.clone();

    stem_plan.tracks[0].pan = 0.0;
    stem_plan.tracks[0].gain_db = 0.0;
    stem_plan.tracks[0].inserts = vec![saturation];

    let bounced = bounce(
        &request(stem_plan, 21, [22, 23]),
        EngineFactories::default(),
        &plugins.bounced,
        &AtomicBool::new(false),
    )
    .expect("bounce");
    let mut prepared = live.clone();

    prepared.tracks[0].instrument = InstrumentPlan {
        kind: "stem".into(),
        gain_db: 0.0,
        params: serde_json::json!({ "path": bounced.path }),
    };
    prepared.tracks[0].inserts = vec![clip];

    let render = |plan: &RenderPlan, factories: EngineFactories| {
        let mut engine =
            Engine::with_factories(plan, OutputMode::Export, factories).expect("engine");
        let mut output = vec![0.0f32; 8 * SECOND as usize * 2];

        engine.process(&mut output);
        output
    };
    let reference = render(&live, EngineFactories::default());
    let played = render(
        &prepared,
        wrap(EngineFactories::default(), &plugins, Mode::Offline),
    );

    assert!(reference.iter().any(|sample| sample.abs() > 0.05));
    assert!(
        peak_difference(&played, &reference) < 1.0e-4,
        "{}",
        peak_difference(&played, &reference)
    );
}

#[test]
fn a_held_note_across_a_join_stays_close_to_one_continuous_render() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let song = plan(&[(SECOND, 5 * SECOND, 60)]);
    let bounced = bounce(
        &request(song.clone(), 6, [7, 8]),
        EngineFactories::default(),
        &store,
        &AtomicBool::new(false),
    )
    .expect("bounce");
    let stem = read(&store.stems.file(&key(6))).expect("stem");
    let reference = continuous(&song, bounced.frames as usize);
    let window = |samples: &[f32], from: u64| -> f32 {
        let slice = &samples[from as usize * 2..(from + SECOND / 10) as usize * 2];

        (slice.iter().map(|sample| sample * sample).sum::<f32>() / slice.len() as f32).sqrt()
    };

    assert!(
        peak_difference(
            &stem[..7 * SECOND as usize],
            &reference[..7 * SECOND as usize]
        ) < 1.0e-4
    );

    let level = 20.0 * (window(&stem, 4 * SECOND) / window(&reference, 4 * SECOND)).log10();

    assert!(level.abs() < 1.0, "{level} dB at the join");
}

#[test]
fn a_cancelled_preparation_leaves_nothing() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let song = plan(&[(SECOND, 2 * SECOND, 60)]);

    assert!(bounce(
        &request(song.clone(), 9, [10, 11]),
        EngineFactories::default(),
        &store,
        &AtomicBool::new(true)
    )
    .is_err());
    assert_eq!(store.usage(), 0);

    let mut short = request(song, 12, [13, 14]);

    short.regions[1].to_frame = 6 * SECOND;
    assert!(bounce(
        &short,
        EngineFactories::default(),
        &store,
        &AtomicBool::new(false)
    )
    .is_err());
}

#[test]
fn two_preparations_of_one_stem_render_it_once() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let song = plan(&[(SECOND, 2 * SECOND, 60)]);
    let job = request(song, 15, [16, 17]);
    let held = store.preparation(&job.key);
    let guard = held.lock().expect("preparation");

    assert_eq!(
        bounce(
            &job,
            EngineFactories::default(),
            &store,
            &AtomicBool::new(true)
        )
        .err(),
        Some("cancelled".into())
    );

    let results = std::thread::scope(|scope| {
        let waiting = [0, 1].map(|_| {
            scope.spawn(|| {
                bounce(
                    &job,
                    EngineFactories::default(),
                    &store,
                    &AtomicBool::new(false),
                )
                .expect("bounce")
            })
        });

        std::thread::sleep(std::time::Duration::from_millis(50));
        drop(guard);

        waiting.map(|thread| thread.join().expect("preparation thread"))
    });
    let rendered: usize = results.iter().map(|bounced| bounced.rendered).sum();

    assert_eq!(
        rendered, 2,
        "the sections render once, the other finds the stem"
    );
}

#[test]
fn two_versions_of_a_track_render_a_section_they_share_once() {
    use nodaw_dsp::traits::{Instrument, InstrumentFactory};

    struct Together(std::sync::Barrier);

    impl InstrumentFactory for Together {
        fn create(
            &self,
            instrument: &InstrumentPlan,
            rate: f32,
        ) -> Result<Box<dyn Instrument>, String> {
            self.0.wait();
            EngineFactories::default()
                .instruments
                .create(instrument, rate)
        }
    }

    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let older = request(plan(&[(SECOND, 2 * SECOND, 60)]), 90, [91, 92]);
    let mut newer = request(plan(&[(SECOND, 2 * SECOND, 60)]), 93, [91, 94]);

    newer.plan.events.push(PlanEvent {
        frame: 6 * SECOND,
        kind: PlanEventKind::Control {
            track: "keys".into(),
            controller: 1,
            value: 10,
        },
    });

    let factories = EngineFactories {
        instruments: Arc::new(Together(std::sync::Barrier::new(2))),
        ..EngineFactories::default()
    };
    let results = std::thread::scope(|scope| {
        let jobs = [&older, &newer].map(|job| {
            let factories = factories.clone();
            let store = &store;

            scope.spawn(move || bounce(job, factories, store, &AtomicBool::new(false)))
        });

        jobs.map(|job| job.join().expect("preparation thread"))
    });
    let rendered: usize = results
        .into_iter()
        .map(|result| result.expect("bounce").rendered)
        .sum();

    assert_eq!(rendered, 3, "three distinct sections, each rendered once");
}

#[derive(serde::Deserialize)]
struct BenchTrack {
    track: String,
    chain: usize,
    request: BounceRequest,
}

#[derive(serde::Deserialize)]
struct BenchSong {
    tracks: Vec<BenchTrack>,
}

fn playback_cost(plan: &RenderPlan, factories: EngineFactories) -> (f64, f64, f64, usize) {
    let mut engine = Engine::with_factories(plan, OutputMode::Export, factories).expect("engine");
    let mut block = vec![0.0f32; 512];
    let budget = 256.0 / 48_000.0;
    let mut loads: Vec<f64> = Vec::new();

    for _ in 0..(plan.duration_frames / 256) {
        let started = std::time::Instant::now();

        engine.process(&mut block);
        loads.push(started.elapsed().as_secs_f64() / budget * 100.0);
    }

    let average = loads.iter().sum::<f64>() / loads.len() as f64;
    let over = loads.iter().filter(|load| **load > 100.0).count();

    loads.sort_by(f64::total_cmp);

    (
        average,
        loads[loads.len() * 99 / 100],
        loads[loads.len() - 1],
        over,
    )
}

#[test]
#[ignore = "needs the reference-song bench compile and the installed content packs"]
fn manual_render_ahead_playback_cost() {
    use nodaw_dsp::factories::DefaultInstrumentFactory;

    let folder = std::path::PathBuf::from(
        std::env::var("NODAW_RENDER_AHEAD_BENCH").expect("NODAW_RENDER_AHEAD_BENCH"),
    );
    let content = std::env::var("NODAW_CONTENT_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| {
            std::path::PathBuf::from(std::env::var("HOME").expect("HOME"))
                .join(".local/share/app.nodaw.desktop/content")
        });
    let cache = tempfile::tempdir().expect("cache");
    let plugins = Plugins {
        hub: crate::plugin_host::hub(),
        frozen: Arc::new(FrozenStore::new(cache.path())),
        takes: Arc::new(FrozenStore::takes(cache.path())),
        bounced: Arc::new(BounceStore::new(cache.path())),
    };
    let live = || {
        wrap(
            EngineFactories {
                instruments: Arc::new(DefaultInstrumentFactory::new(Some(content.clone()))),
                effects: EngineFactories::default().effects,
            },
            &plugins,
            Mode::Live,
        )
    };
    let exporting = || {
        wrap(
            EngineFactories {
                instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(content.clone()))),
                effects: EngineFactories::default().effects,
            },
            &plugins,
            Mode::Offline,
        )
    };
    let mut songs: Vec<_> = std::fs::read_dir(folder.join("plans"))
        .expect("plans")
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect();

    songs.sort();
    println!("| song | prepared tracks | prepare s | live avg / p99 / max % (blocks over) | prepared avg / p99 / max % (blocks over) |");
    println!("|---|---|---|---|---|");

    for path in songs {
        let name = path
            .file_stem()
            .expect("name")
            .to_string_lossy()
            .into_owned();
        let plan: RenderPlan =
            serde_json::from_slice(&std::fs::read(&path).expect("plan")).expect("plan json");
        let song: BenchSong = serde_json::from_slice(
            &std::fs::read(folder.join("render-ahead").join(format!("{name}.json")))
                .expect("render-ahead"),
        )
        .expect("render-ahead json");
        let off = playback_cost(&plan, live());
        let started = std::time::Instant::now();
        let mut prepared = plan.clone();

        for entry in &song.tracks {
            let bounced = bounce(
                &entry.request,
                exporting(),
                &plugins.bounced,
                &AtomicBool::new(false),
            )
            .expect("bounce");
            let index = prepared
                .tracks
                .iter()
                .position(|track| track.id == entry.track)
                .expect("track");
            let track = &mut prepared.tracks[index];

            track.instrument = InstrumentPlan {
                kind: "stem".into(),
                gain_db: 0.0,
                params: serde_json::json!({ "path": bounced.path }),
            };
            track.inserts.drain(..entry.chain);

            for lane in prepared
                .automation
                .iter_mut()
                .filter(|lane| lane.track == entry.track)
            {
                if let AutomationTarget::Insert { slot, .. } = &mut lane.target {
                    *slot -= entry.chain as u8;
                }
            }
        }

        let prepare = started.elapsed().as_secs_f64();
        let on = playback_cost(&prepared, live());

        println!(
            "| {name} | {} | {prepare:.1} | {:.1} / {:.1} / {:.1} ({}) | {:.1} / {:.1} / {:.1} ({}) |",
            song.tracks.len(),
            off.0,
            off.1,
            off.2,
            off.3,
            on.0,
            on.1,
            on.2,
            on.3
        );
    }
}

#[test]
fn pruning_keeps_what_plays_and_what_a_preparation_uses() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let song = plan(&[(SECOND, 2 * SECOND, 60)]);

    for (stem, sections) in [(31, [32, 33]), (34, [35, 36]), (37, [38, 39])] {
        bounce(
            &request(song.clone(), stem, sections),
            EngineFactories::default(),
            &store,
            &AtomicBool::new(false),
        )
        .expect("bounce");
    }

    let playing = store.map(&store.path_of(&key(31))).expect("map");
    let _preparing = store.use_keys(vec![key(34), key(35), key(36)]);

    store.prune(0);

    assert!(
        store.stems.verify(&key(31)).is_some(),
        "a playing stem stays"
    );
    assert!(
        store.stems.verify(&key(34)).is_some() && store.regions.verify(&key(35)).is_some(),
        "a running preparation's files stay"
    );
    assert!(
        store.stems.verify(&key(37)).is_none() && store.regions.verify(&key(38)).is_none(),
        "the rest goes"
    );
    drop(playing);
}

#[test]
fn a_held_stem_outlives_a_clear_until_it_is_released() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());

    bounce(
        &request(plan(&[(SECOND, 2 * SECOND, 60)]), 41, [42, 43]),
        EngineFactories::default(),
        &store,
        &AtomicBool::new(false),
    )
    .expect("bounce");

    store.hold_keys(&[key(41)]);
    store.prune(0);
    assert!(
        store.stems.verify(&key(41)).is_some(),
        "held through a clear"
    );

    store.release_keys(&[key(41)]);
    store.prune(0);
    assert!(store.stems.verify(&key(41)).is_none(), "released, it goes");
}

#[test]
fn a_song_switch_drops_other_songs_sections_and_their_stems_stay_until_the_budget_needs_room() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let song = plan(&[(SECOND, 2 * SECOND, 60)]);
    let bytes = |file: std::path::PathBuf| {
        let metadata = std::fs::metadata(&file).expect("file");

        crate::filesystem::sparse::allocated_len(&file, &metadata)
    };

    for (stem, sections) in [(41, [42, 43]), (44, [45, 46]), (47, [48, 49])] {
        bounce(
            &request(song.clone(), stem, sections),
            EngineFactories::default(),
            &store,
            &AtomicBool::new(false),
        )
        .expect("bounce");
    }

    let active = [41, 42, 43].map(key).to_vec();
    let stem = bytes(store.stems.file(&key(41)));
    let pinned = stem + bytes(store.regions.file(&key(42))) + bytes(store.regions.file(&key(43)));

    store.pin(active.clone());
    store.prune(u64::MAX);
    assert!(
        [44, 47]
            .iter()
            .all(|seed| store.stems.verify(&key(*seed)).is_some()),
        "the stems another song opens with stay"
    );
    assert!(
        [45, 46, 48, 49]
            .iter()
            .all(|seed| store.regions.verify(&key(*seed)).is_none()),
        "their sections go"
    );
    assert!(store.regions.verify(&key(42)).is_some() && store.regions.verify(&key(43)).is_some());

    std::fs::File::options()
        .append(true)
        .open(store.stems.file(&key(47)))
        .and_then(|file| {
            file.set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600))
        })
        .expect("age");
    assert_eq!(
        store.stored(&[key(44), key(50)]).len(),
        1,
        "only stems on disk are found"
    );
    store.prune(pinned + stem);
    assert!(store.stems.verify(&key(44)).is_some() && store.stems.verify(&key(47)).is_none());

    store.prune(0);
    assert!(store.stems.verify(&key(41)).is_some() && store.regions.verify(&key(43)).is_some());
    assert!(store.stems.verify(&key(44)).is_none());
}

#[test]
fn a_projects_share_counts_the_files_it_uses_and_forgets_the_ones_gone() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let song = plan(&[(SECOND, 2 * SECOND, 60)]);

    for (stem, sections) in [(51, [52, 53]), (54, [55, 56])] {
        bounce(
            &request(song.clone(), stem, sections),
            EngineFactories::default(),
            &store,
            &AtomicBool::new(false),
        )
        .expect("bounce");
    }

    store.tag("p1", &[51, 52, 53].map(key));
    store.tag("p2", &[51, 54, 55, 56].map(key));

    let p1 = store.project_usage("p1");
    let p2 = store.project_usage("p2");

    assert!(p1 > 0 && p2 > p1, "p1 {p1}, p2 {p2}");
    assert!(p2 <= store.usage(), "a share is never more than the whole");
    assert_eq!(store.project_usage("p3"), 0);

    store.prune(0);

    let reopened = BounceStore::new(folder.path());

    assert_eq!(reopened.project_usage("p2"), 0);
    assert_eq!(reopened.project_usage("p1"), 0);
}

#[test]
fn the_budget_is_what_the_tracks_use_plus_the_free_disk_beyond_its_reserve() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());

    bounce(
        &request(plan(&[(SECOND, 2 * SECOND, 60)]), 61, [62, 63]),
        EngineFactories::default(),
        &store,
        &AtomicBool::new(false),
    )
    .expect("bounce");

    let available = fs4::available_space(folder.path()).expect("free space");
    let budget = store.budget().expect("a readable disk");

    assert!(budget >= store.usage(), "what is kept now always fits");
    assert!(
        budget <= store.usage() + available.saturating_sub(DISK_RESERVE_MIN_BYTES),
        "the reserve stays free"
    );
    assert_eq!(
        store.prune_to_disk(),
        0,
        "nothing goes while the disk has room"
    );
}

#[test]
fn a_preparation_the_user_waits_for_renders_its_sections_side_by_side_into_the_same_stem() {
    let folder = tempfile::tempdir().expect("temp");
    let store = BounceStore::new(folder.path());
    let song = plan(&[(SECOND / 5, SECOND, 60), (5 * SECOND, 6 * SECOND, 67)]);
    let urgent = bounce_at(
        &request(song.clone(), 51, [52, 53]),
        EngineFactories::default(),
        &store,
        &AtomicBool::new(false),
        Priority::User,
    )
    .expect("bounce");

    assert_eq!((urgent.rendered, urgent.reused), (2, 0));

    let stem = read(&store.stems.file(&key(51))).expect("stem");
    let reference = continuous(&song, urgent.frames as usize);

    assert!(
        peak_difference(&stem, &reference) < 1.0e-4,
        "{}",
        peak_difference(&stem, &reference)
    );
}

#[test]
fn sections_spread_over_engines_by_their_length() {
    let song = plan(&[(SECOND, 2 * SECOND, 60)]);
    let mut request = request(song, 61, [62, 63]);

    request.regions = [(0, 1), (1, 5), (5, 8)]
        .into_iter()
        .enumerate()
        .map(|(index, (from, to))| BounceRegion {
            key: key(70 + index as u8),
            from_frame: from * SECOND,
            to_frame: to * SECOND,
        })
        .collect();

    assert_eq!(balanced(&request, &[0, 1, 2], 2), [vec![1], vec![0, 2]]);
    assert_eq!(balanced(&request, &[2], 3), [vec![2]]);
}
