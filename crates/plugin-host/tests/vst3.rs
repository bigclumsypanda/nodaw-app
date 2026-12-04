#![cfg(target_os = "linux")]

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::client::{scan, Helper};
use nodaw_plugin_ipc::control::{
    Command, KeyswitchKind, NoteDialect, Notice, PluginFormat, PluginKind, Reply,
};
use nodaw_plugin_ipc::ring::{
    BlockRequest, Published, RingEvent, Transport, EXPRESSION_BRIGHTNESS, EXPRESSION_PRESSURE,
    EXPRESSION_VOLUME,
};
use nodaw_vst3_fixtures::{GAIN_ID, LEVEL, MODE, PROGRAM, PROGRAMS, PROGRAM_LIST, TONE_ID, ZOOM};

const TIMEOUT: Duration = Duration::from_secs(10);
const BLOCK: usize = 256;

fn helper_binary() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_nodaw-plugin-host"))
}

fn bundle() -> PathBuf {
    let exe = std::env::current_exe().expect("test binary");
    let profile = exe
        .parent()
        .and_then(Path::parent)
        .expect("target/<profile>");
    let name = format!(
        "{}nodaw_vst3_fixtures{}",
        std::env::consts::DLL_PREFIX,
        std::env::consts::DLL_SUFFIX
    );
    let library = [profile.join(&name), profile.join("deps").join(&name)]
        .into_iter()
        .find(|candidate| candidate.exists())
        .unwrap_or_else(|| {
            let status = std::process::Command::new(env!("CARGO"))
                .args(["build", "-p", "nodaw-vst3-fixtures"])
                .status()
                .expect("cargo");

            assert!(status.success(), "building the VST3 fixtures failed");

            profile.join(&name)
        });
    let bundle = profile
        .join("vst3-fixture-bundle")
        .join("NoDAW Fixtures.vst3");
    let binary = bundle.join("Contents/x86_64-linux/NoDAW Fixtures.so");
    let modified = |path: &std::path::Path| {
        std::fs::metadata(path)
            .and_then(|meta| meta.modified())
            .ok()
    };

    if modified(&binary) < modified(&library) {
        let staged = binary.with_extension(format!(
            "so.{}.{:?}",
            std::process::id(),
            std::thread::current().id()
        ));

        std::fs::create_dir_all(binary.parent().expect("folder")).expect("bundle");
        std::fs::copy(&library, &staged).expect("copy");
        std::fs::rename(&staged, &binary).expect("place");
    }

    bundle
}

fn spawn(plugin: &str) -> Helper {
    let mut helper = Helper::spawn(
        &helper_binary(),
        &nodaw_plugin_ipc::client::default_ring_dir(),
    )
    .expect("helper");

    helper.load(&bundle(), plugin, TIMEOUT).expect("load");

    helper
}

fn ok(helper: &mut Helper, command: Command) {
    assert_eq!(
        helper.request(command, TIMEOUT).expect("request"),
        Reply::Ok
    );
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

fn state(helper: &mut Helper) -> String {
    match helper.request(Command::GetState, TIMEOUT).expect("state") {
        Reply::State { state: Some(state) } => state,
        other => panic!("unexpected {other:?}"),
    }
}

fn block(
    helper: &mut Helper,
    seq: u32,
    events: &[RingEvent],
    input: Option<(&[f32], &[f32])>,
) -> (Vec<f32>, Vec<f32>) {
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

    assert!(
        helper
            .ring_mut()
            .wait_collect(seq, &mut left, &mut right, Some(Duration::from_secs(2))),
        "block {seq}"
    );

    (left, right)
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

#[test]
fn a_vst3_bundle_scans_with_kinds_buses_stepped_parameters_and_programs() {
    let report = scan(&helper_binary(), &bundle(), TIMEOUT).expect("scan");
    let tone = report
        .plugins
        .iter()
        .find(|plugin| plugin.id == TONE_ID)
        .expect("tone");
    let gain = report
        .plugins
        .iter()
        .find(|plugin| plugin.id == GAIN_ID)
        .expect("gain");

    assert_eq!(
        report.plugins.len(),
        2,
        "the controller class is not a plugin"
    );
    assert_eq!(
        (
            tone.format,
            tone.kind,
            tone.vendor.as_str(),
            tone.version.as_str()
        ),
        (
            PluginFormat::Vst3,
            PluginKind::Instrument,
            "NoDAW Tests",
            "1.2.3"
        )
    );
    assert_eq!(
        (tone.audio_inputs.len(), tone.audio_outputs[0].channels),
        (0, 2)
    );
    assert_eq!(tone.note_inputs[0].dialects, [NoteDialect::Midi]);
    assert_eq!(tone.features, ["instrument", "synth"]);

    let mode = tone
        .params
        .iter()
        .find(|param| param.id == MODE)
        .expect("mode");

    assert_eq!(
        (mode.min, mode.max, mode.stepped, mode.enumerated),
        (0.0, 3.0, true, true)
    );
    assert_eq!(mode.text, ["Sine", "Sine", "Noise"]);
    assert_eq!(
        (gain.kind, gain.audio_inputs[0].channels),
        (PluginKind::Effect, 2)
    );

    let programs: Vec<(&str, Option<&str>)> = report
        .presets
        .iter()
        .map(|preset| (preset.name.as_str(), preset.key.as_deref()))
        .collect();

    assert_eq!(
        programs,
        [
            ("Quiet", Some("program:7:0")),
            ("Loud", Some("program:7:1"))
        ]
    );
}

#[test]
fn notes_land_at_exact_offsets_and_midi_controllers_reach_mapped_parameters() {
    let mut helper = spawn(TONE_ID);

    ok(&mut helper, Command::Activate);

    let (left, right) = block(
        &mut helper,
        0,
        &[
            RingEvent::note_on(10, 1, 60, 1.0),
            RingEvent::note_off(100, 1, 60),
        ],
        None,
    );

    assert!(left[..10].iter().all(|sample| *sample == 0.0));
    assert!(
        left[10..100]
            .iter()
            .all(|sample| (sample.abs() - 0.5).abs() < 1e-6),
        "{:?}",
        &left[8..14]
    );
    assert!(left[100..].iter().all(|sample| *sample == 0.0));
    assert_eq!(left, right);

    let (left, _) = block(
        &mut helper,
        1,
        &[
            RingEvent::midi(0, [0xB0, 7, 127]),
            RingEvent::note_on(0, 2, 64, 1.0),
        ],
        None,
    );

    assert!((left[0].abs() - 1.0).abs() < 1e-6, "{}", left[0]);
}

#[test]
fn note_expressions_and_polyphonic_pressure_reach_their_note() {
    let mut helper = spawn(TONE_ID);

    ok(&mut helper, Command::Activate);

    let (left, _) = block(
        &mut helper,
        0,
        &[
            RingEvent::note_on(0, 5, 60, 1.0),
            RingEvent::note_expression(40, 5, 60, EXPRESSION_VOLUME, 0.5),
            RingEvent::note_expression(60, 5, 60, EXPRESSION_BRIGHTNESS, 0.0),
            RingEvent::note_expression(70, 9, 61, EXPRESSION_VOLUME, 0.0),
            RingEvent::note_expression(100, 5, 60, EXPRESSION_PRESSURE, 0.2),
            RingEvent::midi(150, [0xA0, 60, 127]),
        ],
        None,
    );
    let level = |range: std::ops::Range<usize>| -> f32 {
        left[range]
            .iter()
            .map(|sample| sample.abs())
            .fold(0.0, f32::max)
    };

    assert!((level(0..40) - 0.5).abs() < 1e-6, "{}", level(0..40));
    assert!((level(40..100) - 0.25).abs() < 1e-6, "{}", level(40..100));
    assert!((level(100..150) - 0.1).abs() < 1e-6, "{}", level(100..150));
    assert!(
        (level(150..BLOCK) - 0.5).abs() < 1e-6,
        "{}",
        level(150..BLOCK)
    );
}

#[test]
fn keyswitches_are_listed_and_switch_the_next_notes() {
    let mut helper = spawn(TONE_ID);
    let Reply::Keyswitches { keyswitches } = helper
        .request(Command::GetKeyswitches, TIMEOUT)
        .expect("keyswitches")
    else {
        panic!("unexpected reply");
    };
    let listed: Vec<(&str, &str, u8, KeyswitchKind)> = keyswitches
        .iter()
        .map(|info| {
            (
                info.title.as_str(),
                info.short_title.as_str(),
                info.key,
                info.kind,
            )
        })
        .collect();

    assert_eq!(
        listed,
        [
            ("Sustain", "Sus", 24, KeyswitchKind::NoteOn),
            ("Palm Mute", "PM", 25, KeyswitchKind::NoteOn)
        ]
    );

    ok(&mut helper, Command::Activate);

    let (muted, _) = block(
        &mut helper,
        0,
        &[
            RingEvent::note_on(0, 1, 25, 1.0),
            RingEvent::note_off(1, 1, 25),
            RingEvent::note_on(2, 2, 60, 1.0),
            RingEvent::note_off(100, 2, 60),
            RingEvent::note_on(120, 3, 24, 1.0),
            RingEvent::note_off(121, 3, 24),
            RingEvent::note_on(122, 4, 60, 1.0),
        ],
        None,
    );

    assert!((muted[50].abs() - 0.125).abs() < 1e-6, "{}", muted[50]);
    assert!((muted[200].abs() - 0.5).abs() < 1e-6, "{}", muted[200]);
}

#[test]
fn stepped_parameters_state_chunks_and_messages_round_trip() {
    let mut helper = spawn(TONE_ID);

    ok(
        &mut helper,
        Command::SetParam {
            id: LEVEL,
            value: 0.3,
        },
    );
    ok(
        &mut helper,
        Command::SetParam {
            id: MODE,
            value: 2.4,
        },
    );
    ok(
        &mut helper,
        Command::SetParam {
            id: ZOOM,
            value: 0.9,
        },
    );

    assert_eq!(
        value(&mut helper, MODE),
        2.0,
        "a stepped parameter takes whole steps"
    );

    let saved = state(&mut helper);
    let mut other = spawn(TONE_ID);

    ok(&mut other, Command::SetState { state: saved });

    assert!((value(&mut other, LEVEL) - 0.3).abs() < 1e-9);
    assert_eq!(value(&mut other, MODE), 2.0);
    assert!((value(&mut other, ZOOM) - 0.9).abs() < 1e-9);

    ok(&mut other, Command::Activate);

    let (left, _) = block(&mut other, 0, &[RingEvent::note_on(0, 1, 60, 1.0)], None);

    assert!((left[0].abs() - 0.3).abs() < 1e-6, "{}", left[0]);
}

#[test]
fn programs_and_preset_files_load_and_the_processor_reports_its_changes() {
    let mut helper = spawn(TONE_ID);

    ok(&mut helper, Command::Activate);
    ok(
        &mut helper,
        Command::LoadPreset {
            file: None,
            key: Some(format!("program:{PROGRAM_LIST}:1")),
        },
    );

    let (left, _) = block(&mut helper, 0, &[RingEvent::note_on(0, 1, 60, 1.0)], None);
    let loud = PROGRAMS[1].1;

    assert!((left[0].abs() as f64 - loud).abs() < 1e-6, "{}", left[0]);
    assert!(notice(&helper, |notice| matches!(notice, Notice::ParamChanged { id, value } if *id == LEVEL && (*value - loud).abs() < 1e-9)).is_some());
    assert!(
        (value(&mut helper, LEVEL) - loud).abs() < 1e-9,
        "the controller learned the processor's change"
    );
    assert_eq!(value(&mut helper, PROGRAM), 1.0);

    let mut source = spawn(TONE_ID);

    ok(
        &mut source,
        Command::SetParam {
            id: LEVEL,
            value: 0.15,
        },
    );

    let chunks = base64_decode(&state(&mut source));
    let file = std::env::temp_dir().join(format!("nodaw-vst3-{}.vstpreset", std::process::id()));

    std::fs::write(&file, vstpreset(&TONE_ID["vst3.".len()..], &chunks)).expect("preset");
    ok(
        &mut helper,
        Command::LoadPreset {
            file: Some(file.to_string_lossy().into()),
            key: None,
        },
    );

    let (left, _) = block(&mut helper, 1, &[], None);

    assert!((left[0].abs() - 0.15).abs() < 1e-6, "{}", left[0]);

    let _ = std::fs::remove_file(file);
}

#[test]
fn an_effect_processes_its_input() {
    let mut helper = spawn(GAIN_ID);
    let input = vec![0.25f32; BLOCK];

    ok(&mut helper, Command::Activate);
    ok(
        &mut helper,
        Command::SetParam {
            id: LEVEL,
            value: 1.0,
        },
    );

    let (left, right) = block(&mut helper, 0, &[], Some((&input, &input)));

    assert!(
        left.iter()
            .chain(&right)
            .all(|sample| (sample - 0.5).abs() < 1e-6),
        "{}",
        left[0]
    );
    assert_eq!(
        helper.ring().stats().audio_allocations,
        0,
        "host code allocated on the audio thread"
    );
}

fn vstpreset(class: &str, state: &[u8]) -> Vec<u8> {
    let chunk = |at: usize| -> (usize, usize) {
        let length = u32::from_le_bytes(state[at..at + 4].try_into().expect("length")) as usize;

        (at + 4, length)
    };
    let (component_at, component_length) = chunk(8);
    let (controller_at, controller_length) = chunk(component_at + component_length);
    let mut bytes = b"VST3".to_vec();

    bytes.extend_from_slice(&1i32.to_le_bytes());
    bytes.extend_from_slice(class.as_bytes());
    bytes.extend_from_slice(&0i64.to_le_bytes());

    let component_offset = bytes.len();

    bytes.extend_from_slice(&state[component_at..component_at + component_length]);

    let controller_offset = bytes.len();

    bytes.extend_from_slice(&state[controller_at..controller_at + controller_length]);

    let list = bytes.len() as i64;

    bytes[40..48].copy_from_slice(&list.to_le_bytes());
    bytes.extend_from_slice(b"List");
    bytes.extend_from_slice(&2i32.to_le_bytes());

    for (id, offset, size) in [
        (b"Comp", component_offset, component_length),
        (b"Cont", controller_offset, controller_length),
    ] {
        bytes.extend_from_slice(id);
        bytes.extend_from_slice(&(offset as i64).to_le_bytes());
        bytes.extend_from_slice(&(size as i64).to_le_bytes());
    }

    bytes
}

fn base64_decode(text: &str) -> Vec<u8> {
    use base64::Engine as _;

    base64::engine::general_purpose::STANDARD
        .decode(text)
        .expect("base64")
}
