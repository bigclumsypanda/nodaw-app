use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use base64::Engine as _;
use nodaw_clap_fixtures::{
    Command as FixtureCommand, ACTIVATIONS_ID, CALLBACKS, COMMAND_ID, CRASH, DELAY, DELAY_FRAMES,
    GAIN, HANG, MIDI_TONE, OFFLINE_CRASH, PARAM_ID, SLOW_LOADER, TONE,
};
use nodaw_plugin_ipc::client::{
    cleanup_orphans, scan, scan_with, Blocklist, Helper, HelperError, ScanError, Shutdown,
};
use nodaw_plugin_ipc::control::{
    Command, NoteDialect, Notice, ParamPage, PluginKind, Reply, StateFileFormat,
};
use nodaw_plugin_ipc::ring::{BlockRequest, Published, RingEvent, Transport, EXPRESSION_VOLUME};

const TIMEOUT: Duration = Duration::from_secs(10);
const BLOCK: usize = 256;

fn helper_binary() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_nodaw-plugin-host"))
}

fn fixtures() -> PathBuf {
    let exe = std::env::current_exe().expect("test binary");
    let profile = exe
        .parent()
        .and_then(Path::parent)
        .expect("target/<profile>");
    let name = format!(
        "{}nodaw_clap_fixtures{}",
        std::env::consts::DLL_PREFIX,
        std::env::consts::DLL_SUFFIX
    );

    let newest = [profile.join(&name), profile.join("deps").join(&name)]
        .into_iter()
        .filter_map(|candidate| {
            let modified = std::fs::metadata(&candidate).ok()?.modified().ok()?;

            Some((modified, candidate))
        })
        .max();

    if let Some((_, candidate)) = newest {
        return candidate;
    }

    let status = std::process::Command::new(env!("CARGO"))
        .args(["build", "-p", "nodaw-clap-fixtures"])
        .status()
        .expect("cargo");

    assert!(status.success(), "building the fixture plugins failed");

    profile.join(name)
}

fn ring_dir() -> PathBuf {
    nodaw_plugin_ipc::client::default_ring_dir()
}

fn spawn(plugin: &str) -> Helper {
    let mut helper = Helper::spawn(&helper_binary(), &ring_dir()).expect("helper");

    helper.load(&fixtures(), plugin, TIMEOUT).expect("load");

    helper
}

fn ok(helper: &mut Helper, command: Command) {
    assert_eq!(
        helper.request(command, TIMEOUT).expect("request"),
        Reply::Ok
    );
}

fn param(helper: &mut Helper) -> f64 {
    match helper.request(Command::GetParams, TIMEOUT).expect("params") {
        Reply::Params { params } => {
            params
                .iter()
                .find(|param| param.id == PARAM_ID)
                .expect("param")
                .value
        }
        other => panic!("unexpected {other:?}"),
    }
}

fn block(
    helper: &mut Helper,
    seq: u32,
    events: &[RingEvent],
    input: Option<(&[f32], &[f32])>,
) -> Option<(Vec<f32>, Vec<f32>)> {
    let request = BlockRequest {
        seq,
        position: u64::from(seq) * BLOCK as u64,
        frames: BLOCK,
        transport: Transport {
            tempo: 120.0,
            beats: 0.0,
            playing: 1,
            ..Transport::default()
        },
        events,
        input,
    };

    assert_eq!(helper.ring_mut().publish(&request), Published::Sent);

    let mut left = vec![0.0f32; BLOCK];
    let mut right = vec![0.0f32; BLOCK];

    helper
        .ring_mut()
        .wait_collect(seq, &mut left, &mut right, Some(Duration::from_secs(2)))
        .then_some((left, right))
}

#[test]
fn scan_lists_plugins_ports_parameters_and_presets() {
    let report = scan(&helper_binary(), &fixtures(), TIMEOUT).expect("scan");
    let ids: Vec<&str> = report
        .plugins
        .iter()
        .map(|plugin| plugin.id.as_str())
        .collect();
    let tone = &report.plugins[0];
    let gain = report
        .plugins
        .iter()
        .find(|plugin| plugin.id == GAIN)
        .expect("gain");

    assert_eq!(
        ids,
        [
            TONE,
            GAIN,
            DELAY,
            CRASH,
            HANG,
            MIDI_TONE,
            CALLBACKS,
            SLOW_LOADER,
            OFFLINE_CRASH
        ]
    );
    assert_eq!(tone.kind, PluginKind::Instrument);
    assert_eq!(
        (
            tone.audio_inputs.len(),
            tone.audio_outputs[0].channels,
            tone.note_inputs.len()
        ),
        (0, 2, 1)
    );
    assert_eq!(
        tone.note_inputs[0].dialects,
        [NoteDialect::Clap, NoteDialect::Midi]
    );
    assert_eq!(tone.note_inputs[0].preferred, Some(NoteDialect::Clap));
    assert_eq!(tone.params[0].name, "level");
    assert_eq!(tone.params[0].text, ["0 %", "50 %", "100 %"]);
    assert!(tone.params[0].automatable);
    assert_eq!(
        (gain.kind, gain.audio_inputs.len(), gain.note_inputs.len()),
        (PluginKind::Effect, 1, 0)
    );
    assert_eq!(
        report
            .presets
            .iter()
            .map(|preset| preset.key.as_deref())
            .collect::<Vec<_>>(),
        [Some("quiet"), Some("loud")]
    );
    assert_eq!(report.presets[0].plugin_ids, [TONE]);
}

#[test]
fn a_crashing_or_hanging_file_fails_its_scan_and_is_blocklisted() {
    let command = |mode: &str| {
        let mut command = std::process::Command::new(helper_binary());

        command
            .arg("scan")
            .arg(fixtures())
            .env("NODAW_FIXTURE_ENTRY", mode);
        command
    };
    let started = Instant::now();

    assert!(matches!(
        scan_with(command("crash"), TIMEOUT),
        Err(ScanError::Crashed(_))
    ));
    assert!(matches!(
        scan_with(command("hang"), Duration::from_secs(1)),
        Err(ScanError::Timeout(_))
    ));
    assert!(started.elapsed() < Duration::from_secs(5));

    let mut blocklist = Blocklist::default();
    let file = std::env::temp_dir().join(format!("nodaw-blocklist-{}.json", std::process::id()));

    blocklist.add(&fixtures(), "hang");
    blocklist.save(&file).expect("save");

    assert!(Blocklist::load(&file).contains(&fixtures()));
    let _ = std::fs::remove_file(file);
}

#[test]
fn parameters_state_and_presets_round_trip() {
    let mut helper = spawn(TONE);

    assert_eq!(param(&mut helper), 0.5);

    ok(
        &mut helper,
        Command::SetParam {
            id: PARAM_ID,
            value: 0.8,
        },
    );
    assert_eq!(param(&mut helper), 0.8);

    let Reply::State { state: Some(state) } =
        helper.request(Command::GetState, TIMEOUT).expect("state")
    else {
        panic!("no state");
    };

    ok(
        &mut helper,
        Command::SetParam {
            id: PARAM_ID,
            value: 0.1,
        },
    );
    ok(
        &mut helper,
        Command::SetState {
            state: state.clone(),
        },
    );
    assert_eq!(param(&mut helper), 0.8);

    let file = std::env::temp_dir().join(format!("nodaw-state-file-{}.bin", std::process::id()));
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&state)
        .expect("state bytes");

    std::fs::write(&file, bytes).expect("preset file");
    ok(
        &mut helper,
        Command::SetParam {
            id: PARAM_ID,
            value: 0.2,
        },
    );
    ok(
        &mut helper,
        Command::LoadPreset {
            file: Some(file.to_string_lossy().into_owned()),
            key: Some(StateFileFormat::Raw.key().into()),
        },
    );
    assert_eq!(param(&mut helper), 0.8);
    std::fs::remove_file(&file).expect("cleanup");
    assert!(matches!(
        helper.request(
            Command::LoadPreset {
                file: Some(file.to_string_lossy().into_owned()),
                key: Some(StateFileFormat::Raw.key().into()),
            },
            TIMEOUT
        ),
        Err(HelperError::Plugin(message)) if message.contains("cannot read the preset")
    ));

    ok(
        &mut helper,
        Command::LoadPreset {
            file: None,
            key: Some("loud".into()),
        },
    );
    assert_eq!(param(&mut helper), 1.0);
    assert!(matches!(
        helper.request(
            Command::LoadPreset {
                file: None,
                key: Some("nope".into())
            },
            TIMEOUT
        ),
        Err(HelperError::Plugin(_))
    ));
    assert_eq!(helper.shutdown(TIMEOUT), Shutdown::Clean);
}

#[test]
fn notes_land_at_exact_offsets_and_parameters_follow_while_active() {
    let mut helper = spawn(TONE);

    ok(&mut helper, Command::Activate);

    let silent = block(&mut helper, 0, &[], None).expect("block 0");
    let start =
        block(&mut helper, 1, &[RingEvent::note_on(37, 7, 60, 1.0)], None).expect("block 1");
    let held = block(&mut helper, 2, &[], None).expect("block 2");
    let end = block(&mut helper, 3, &[RingEvent::note_off(100, 7, 60)], None).expect("block 3");

    assert!(silent.0.iter().all(|sample| *sample == 0.0));
    assert!(
        start.0[..37].iter().all(|sample| *sample == 0.0),
        "nothing before the note's offset"
    );
    assert!(
        start.0[37..]
            .iter()
            .chain(&start.1[37..])
            .all(|sample| sample.abs() == 0.5),
        "level 0.5 × velocity 1 from the offset on"
    );
    assert!(held.0.iter().all(|sample| sample.abs() == 0.5));
    assert!(
        end.0[..100].iter().all(|sample| sample.abs() == 0.5)
            && end.0[100..].iter().all(|sample| *sample == 0.0)
    );

    ok(
        &mut helper,
        Command::SetParam {
            id: PARAM_ID,
            value: 0.25,
        },
    );

    let changed = block(
        &mut helper,
        4,
        &[
            RingEvent::note_on(0, 8, 62, 1.0),
            RingEvent::param(128, PARAM_ID, 1.0),
        ],
        None,
    )
    .expect("block 4");

    assert!(
        changed.0[..128].iter().all(|sample| sample.abs() == 0.25),
        "the queued change applies at the next block"
    );
    assert!(
        changed.0[128..].iter().all(|sample| sample.abs() == 1.0),
        "a ring parameter event applies at its offset"
    );

    ok(&mut helper, Command::Reset);
    std::thread::sleep(Duration::from_millis(50));
    assert!(
        block(&mut helper, 5, &[], None)
            .expect("block 5")
            .0
            .iter()
            .all(|sample| *sample == 0.0),
        "reset ends held notes"
    );
    assert_eq!(helper.shutdown(TIMEOUT), Shutdown::Clean);
}

#[test]
fn a_note_expression_reaches_its_note() {
    let mut helper = spawn(TONE);

    ok(&mut helper, Command::Activate);

    let (left, _) = block(
        &mut helper,
        0,
        &[
            RingEvent::note_on(0, 3, 60, 1.0),
            RingEvent::note_expression(64, 3, 60, EXPRESSION_VOLUME, 0.5),
            RingEvent::note_expression(96, 4, 61, EXPRESSION_VOLUME, 0.0),
        ],
        None,
    )
    .expect("block");

    assert!(left[..64].iter().all(|sample| sample.abs() == 0.5));
    assert!(
        left[64..].iter().all(|sample| sample.abs() == 0.25),
        "{}",
        left[64]
    );
}

#[test]
fn effects_process_input_and_report_latency_and_tail() {
    let ramp: Vec<f32> = (0..BLOCK)
        .map(|frame| frame as f32 / BLOCK as f32)
        .collect();
    let mut gain = spawn(GAIN);

    ok(&mut gain, Command::Activate);

    let (left, right) = block(&mut gain, 0, &[], Some((&ramp, &ramp))).expect("gain block");

    assert!(left
        .iter()
        .zip(&right)
        .zip(&ramp)
        .all(|((left, right), input)| *left == input * 0.5 && *right == input * 0.5));

    let mut helper = Helper::spawn(&helper_binary(), &ring_dir()).expect("helper");
    let loaded = helper.load(&fixtures(), DELAY, TIMEOUT).expect("load");
    let mut impulse = vec![0.0f32; BLOCK];

    impulse[10] = 1.0;
    assert_eq!(loaded.latency, 0);
    ok(&mut helper, Command::Activate);

    let info = helper.request(Command::GetInfo, TIMEOUT).expect("info");

    assert!(
        matches!(info, Reply::Info { latency, .. } if latency == DELAY_FRAMES as u32),
        "{info:?}"
    );

    let (left, _) = block(&mut helper, 0, &[], Some((&impulse, &impulse))).expect("delay block");

    assert_eq!(
        left.iter().position(|sample| sample.abs() == 1.0),
        Some(10 + DELAY_FRAMES)
    );

    std::thread::sleep(Duration::from_millis(100));
    let _ = helper.request(Command::GetParams, TIMEOUT);
    assert!(helper.notices().contains(&Notice::Tail {
        frames: DELAY_FRAMES as u32
    }));
    assert_eq!(
        helper.request(Command::GetInfo, TIMEOUT).expect("info"),
        Reply::Info {
            latency: DELAY_FRAMES as u32,
            tail: Some(DELAY_FRAMES as u32)
        }
    );
}

#[test]
fn a_crashing_plugin_takes_only_its_helper_down() {
    let mut helper = spawn(CRASH);
    let ring = helper.ring().path().to_path_buf();

    ok(&mut helper, Command::Activate);
    assert!(block(&mut helper, 0, &[RingEvent::note_on(0, 1, 64, 1.0)], None).is_some());
    assert!(
        block(&mut helper, 1, &[RingEvent::note_on(5, 2, 0, 1.0)], None).is_none(),
        "no result from a crashed helper"
    );

    std::thread::sleep(Duration::from_millis(200));
    assert!(!helper.is_running());
    assert!(matches!(
        helper.request(Command::GetParams, Duration::from_secs(1)),
        Err(HelperError::Closed | HelperError::Timeout(..))
    ));

    drop(helper);
    assert!(!ring.exists(), "the ring is unlinked");
}

#[test]
fn a_hanging_plugin_is_killed_at_shutdown() {
    let mut helper = spawn(HANG);
    let ring = helper.ring().path().to_path_buf();

    ok(&mut helper, Command::Activate);

    let started = Instant::now();
    let request = BlockRequest {
        seq: 0,
        position: 0,
        frames: BLOCK,
        transport: Transport::default(),
        events: &[RingEvent::note_on(0, 1, 0, 1.0)],
        input: None,
    };
    let mut left = vec![0.0f32; BLOCK];
    let mut right = vec![0.0f32; BLOCK];

    helper.ring_mut().publish(&request);
    assert!(!helper.ring_mut().wait_collect(
        0,
        &mut left,
        &mut right,
        Some(Duration::from_millis(300))
    ));
    assert!(
        !helper.ring_mut().collect(0, &mut left, &mut right),
        "collect never waits"
    );
    assert!(started.elapsed() < Duration::from_secs(2));
    assert_eq!(
        helper.shutdown(Duration::from_millis(500)),
        Shutdown::Killed
    );

    drop(helper);
    assert!(!ring.exists());
}

#[test]
fn killing_the_helper_mid_processing_never_blocks_the_parent() {
    let mut helper = spawn(TONE);

    ok(&mut helper, Command::Activate);
    assert!(block(&mut helper, 0, &[RingEvent::note_on(0, 1, 60, 1.0)], None).is_some());

    let pid = helper.pid().to_string();
    let killed = if cfg!(windows) {
        std::process::Command::new("taskkill")
            .args(["/F", "/PID", &pid])
            .status()
    } else {
        std::process::Command::new("kill")
            .args(["-KILL", &pid])
            .status()
    }
    .expect("kill");

    assert!(killed.success());
    std::thread::sleep(Duration::from_millis(100));

    let started = Instant::now();
    let mut left = vec![0.0f32; BLOCK];
    let mut right = vec![0.0f32; BLOCK];

    for seq in 1..40u32 {
        let request = BlockRequest {
            seq,
            position: u64::from(seq) * BLOCK as u64,
            frames: BLOCK,
            transport: Transport::default(),
            events: &[],
            input: None,
        };

        helper.ring_mut().publish(&request);
        assert!(!helper.ring_mut().collect(seq - 1, &mut left, &mut right));
    }

    assert!(
        started.elapsed() < Duration::from_millis(50),
        "publishing and collecting never wait"
    );
    assert!(!helper.is_running());
    assert_eq!(helper.shutdown(TIMEOUT), Shutdown::AlreadyGone);
}

#[test]
fn the_helper_exits_when_its_parent_closes_the_control_channel() {
    let mut child = std::process::Command::new(helper_binary())
        .arg("run")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .spawn()
        .expect("helper");

    drop(child.stdin.take());

    let started = Instant::now();

    while child.try_wait().expect("wait").is_none() {
        assert!(
            started.elapsed() < Duration::from_secs(5),
            "the helper outlived its parent's channel"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn orphan_rings_of_dead_processes_are_removed() {
    let dir = std::env::temp_dir().join(format!("nodaw-orphans-{}", std::process::id()));

    std::fs::create_dir_all(&dir).expect("dir");
    std::fs::write(dir.join("nodaw-plugin-999999999-0"), b"").expect("dead");
    std::fs::write(
        dir.join(format!("nodaw-plugin-{}-0", std::process::id())),
        b"",
    )
    .expect("alive");

    assert_eq!(cleanup_orphans(&dir), 1);
    assert!(dir
        .join(format!("nodaw-plugin-{}-0", std::process::id()))
        .exists());
    let _ = std::fs::remove_dir_all(dir);
}

fn notice(helper: &Helper, found: impl Fn(&Notice) -> bool) -> Option<Notice> {
    let deadline = Instant::now() + Duration::from_secs(5);

    while Instant::now() < deadline {
        if let Some(notice) = helper.notices().into_iter().find(|notice| found(notice)) {
            return Some(notice);
        }

        std::thread::sleep(Duration::from_millis(5));
    }

    None
}

fn value(helper: &mut Helper, id: u32) -> f64 {
    match helper.request(Command::GetParams, TIMEOUT).expect("params") {
        Reply::Params { params } => {
            params
                .iter()
                .find(|param| param.id == id)
                .expect("param")
                .value
        }
        other => panic!("unexpected {other:?}"),
    }
}

fn command(helper: &mut Helper, command: FixtureCommand) {
    ok(
        helper,
        Command::SetParam {
            id: COMMAND_ID,
            value: f64::from(command as u32),
        },
    );
}

#[test]
fn a_midi_only_instrument_gets_its_notes_as_midi_at_their_offsets() {
    let mut helper = spawn(MIDI_TONE);

    ok(
        &mut helper,
        Command::SetParam {
            id: PARAM_ID,
            value: 1.0,
        },
    );
    ok(&mut helper, Command::Activate);

    let start =
        block(&mut helper, 0, &[RingEvent::note_on(37, 5, 60, 0.5)], None).expect("block 0");
    let end = block(&mut helper, 1, &[RingEvent::note_off(100, 5, 60)], None).expect("block 1");
    let velocity = 64.0 / 127.0;

    assert!(start.0[..37].iter().all(|sample| *sample == 0.0));
    assert!(
        start.0[37..]
            .iter()
            .all(|sample| (sample.abs() - velocity).abs() < 1e-6),
        "MIDI velocity 64 from the offset on"
    );
    assert!(
        end.0[..100].iter().all(|sample| sample.abs() > 0.0)
            && end.0[100..].iter().all(|sample| *sample == 0.0)
    );
}

#[test]
fn an_idle_active_plugin_gets_parameters_and_flushes_without_blocks() {
    let mut helper = spawn(CALLBACKS);

    ok(&mut helper, Command::Activate);
    ok(
        &mut helper,
        Command::SetParam {
            id: PARAM_ID,
            value: 0.25,
        },
    );

    let deadline = Instant::now() + Duration::from_secs(2);

    while value(&mut helper, PARAM_ID) != 0.25 && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(5));
    }

    assert_eq!(
        value(&mut helper, PARAM_ID),
        0.25,
        "applied by a flush, no block sent"
    );

    command(&mut helper, FixtureCommand::Flush);
    assert_eq!(
        notice(&helper, |notice| matches!(
            notice,
            Notice::ParamChanged { id: PARAM_ID, .. }
        )),
        Some(Notice::ParamChanged {
            id: PARAM_ID,
            value: 0.75
        }),
        "the requested flush ran and its output came back"
    );
    assert_eq!(helper.ring().stats().processed, 0);
}

#[test]
fn restart_rescan_and_clear_requests_are_served() {
    let mut helper = spawn(CALLBACKS);

    ok(&mut helper, Command::Activate);
    assert_eq!(value(&mut helper, ACTIVATIONS_ID), 1.0);

    command(&mut helper, FixtureCommand::Restart);
    assert!(
        notice(&helper, |notice| matches!(notice, Notice::Restarted { .. })).is_some(),
        "restarted"
    );
    assert_eq!(value(&mut helper, ACTIVATIONS_ID), 2.0);
    assert!(
        block(&mut helper, 0, &[RingEvent::note_on(0, 1, 60, 1.0)], None).is_some(),
        "the ring works after the restart"
    );

    command(&mut helper, FixtureCommand::Rescan);

    let Some(Notice::ParamsRescanned { params, values }) = notice(&helper, |notice| {
        matches!(notice, Notice::ParamsRescanned { .. })
    }) else {
        panic!("no rescan");
    };

    assert_eq!(params[0].name, "renamed");
    assert_eq!(values.len(), 3);

    command(&mut helper, FixtureCommand::Clear);
    assert!(notice(&helper, |notice| *notice
        == Notice::ParamCleared { id: PARAM_ID })
    .is_some());
}

#[test]
fn the_audio_path_never_allocates_on_floods_logs_or_failures() {
    let mut helper = spawn(CALLBACKS);
    let mut seq = 0;

    ok(&mut helper, Command::Activate);

    for step in [
        None,
        Some(FixtureCommand::Flood),
        Some(FixtureCommand::Log),
        Some(FixtureCommand::Fail),
        None,
    ] {
        let events = step.map(|command| RingEvent::param(0, COMMAND_ID, f64::from(command as u32)));

        for repeat in 0..4 {
            let events = if repeat == 0 { events.as_slice() } else { &[] };

            assert!(
                block(&mut helper, seq, events, None).is_some(),
                "block {seq}"
            );
            seq += 1;
        }
    }

    let logged = |message: &Notice, text: &str| matches!(message, Notice::Log { message, .. } if message.contains(text));
    let mut seen = Vec::new();
    let deadline = Instant::now() + Duration::from_secs(5);

    while Instant::now() < deadline
        && !(seen
            .iter()
            .any(|notice| logged(notice, "logged from the audio thread"))
            && seen.iter().any(|notice| logged(notice, "failed 1 blocks")))
    {
        seen.extend(helper.notices());
        std::thread::sleep(Duration::from_millis(5));
    }

    assert!(
        seen.iter()
            .any(|notice| logged(notice, "logged from the audio thread")),
        "{seen:?}"
    );
    assert!(
        seen.iter().any(|notice| logged(notice, "failed 1 blocks")),
        "{seen:?}"
    );
    assert!(helper.is_running());
    assert_eq!(
        helper.ring().stats().audio_allocations,
        0,
        "host code allocated on the audio thread"
    );
}

#[cfg(unix)]
#[test]
fn a_stopped_helper_bounds_requests_and_shutdown_even_with_a_large_state() {
    let mut helper = spawn(TONE);
    let ring = helper.ring().path().to_path_buf();
    let pid = helper.pid();

    ok(&mut helper, Command::Activate);
    assert!(std::process::Command::new("kill")
        .args(["-STOP", &pid.to_string()])
        .status()
        .expect("kill")
        .success());

    let state = "A".repeat(8 << 20);
    let started = Instant::now();
    let result = helper.request(Command::SetState { state }, Duration::from_millis(300));

    assert!(
        matches!(result, Err(HelperError::Timeout(..))),
        "{result:?}"
    );
    assert!(
        started.elapsed() < Duration::from_secs(1),
        "the request returned after {:?}",
        started.elapsed()
    );

    let started = Instant::now();

    assert_eq!(
        helper.shutdown(Duration::from_millis(300)),
        Shutdown::Killed
    );
    assert!(
        started.elapsed() < Duration::from_secs(1),
        "shutdown took {:?}",
        started.elapsed()
    );
    drop(helper);
    assert!(!ring.exists());
    assert!(
        !Path::new(&format!("/proc/{pid}")).exists(),
        "the helper was reaped"
    );
}

#[test]
fn describes_main_control_pages_and_reads_values_from_text() {
    let mut helper = spawn(TONE);

    match helper
        .request(Command::DescribeParams, TIMEOUT)
        .expect("describe")
    {
        Reply::Described { params, pages } => {
            assert_eq!(
                pages,
                vec![ParamPage {
                    section: "Fixture".into(),
                    name: "Main".into(),
                    params: vec![PARAM_ID]
                }]
            );
            assert!(params.iter().all(|param| !param.bypass));
        }
        other => panic!("unexpected {other:?}"),
    }

    let read = |helper: &mut Helper, text: &str| match helper
        .request(
            Command::ParamFromText {
                id: PARAM_ID,
                text: text.into(),
            },
            TIMEOUT,
        )
        .expect("text")
    {
        Reply::ParamValue { value } => value,
        other => panic!("unexpected {other:?}"),
    };

    assert_eq!(read(&mut helper, "25 %"), Some(0.25));
    assert_eq!(read(&mut helper, "loud"), None);

    match helper
        .request(
            Command::ParamToText {
                id: PARAM_ID,
                value: 0.6,
            },
            TIMEOUT,
        )
        .expect("text")
    {
        Reply::ParamText { text } => assert_eq!(text.as_deref(), Some("60 %")),
        other => panic!("unexpected {other:?}"),
    }
}
