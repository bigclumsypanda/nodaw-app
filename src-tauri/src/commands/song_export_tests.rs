use super::*;
use nodaw_dsp::plan::{PlanEvent, PlanEventKind};

fn plan() -> RenderPlan {
    let mut plan = nodaw_dsp::testing::fixture_plan();
    plan.duration_frames = 96_000;
    plan.tracks.retain(|track| track.id == "bass");
    plan.tracks[0].inserts.clear();
    plan.tracks[0].sends.clear();
    plan.tracks[0].bus = "master".into();
    plan.buses.clear();
    plan.master.inserts.clear();
    plan.master.gain_db = -6.0;
    plan.automation.clear();
    plan.events = vec![
        PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track: "bass".into(),
                id: 1,
                pitch: 60,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        },
        PlanEvent {
            frame: 12_000,
            kind: PlanEventKind::NoteOff {
                track: "bass".into(),
                id: 1,
                pitch: 60,
            },
        },
        PlanEvent {
            frame: 84_000,
            kind: PlanEventKind::NoteOn {
                track: "bass".into(),
                id: 2,
                pitch: 67,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        },
        PlanEvent {
            frame: 95_999,
            kind: PlanEventKind::NoteOff {
                track: "bass".into(),
                id: 2,
                pitch: 67,
            },
        },
    ];
    plan
}

fn decode(bytes: &[u8]) -> Vec<f32> {
    let mut reader = nanomp3::SliceReader::<f32>::new(bytes);
    let mut output = Vec::new();

    assert_eq!(reader.channels().map(|channels| channels.num()), Some(2));

    while let Some(frame) = reader.read_frame().expect("valid MP3 stream") {
        output.extend_from_slice(frame);
    }

    output
}

fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

#[test]
fn full_song_roundtrips_last_note_release_and_duration_metadata() {
    let plan = plan();
    let (bytes, frames) = render_song_mp3(
        &plan,
        EngineFactories::default(),
        &SongTags {
            title: Some("Night".into()),
            ..SongTags::default()
        },
        Some("Alexander Holm — CC-BY-3.0"),
    )
    .unwrap();
    let decoded = decode(&bytes);
    assert!(
        frames > plan.duration_frames + 4_800,
        "include the final note's release"
    );
    assert!(
        (decoded.len() as i64 / 2 - frames as i64).abs() <= 2304,
        "MP3 padding is bounded"
    );
    assert!(
        rms(&decoded[84_000 * 2..96_000 * 2]) > 0.005,
        "the final section is audible"
    );
    assert!(
        rms(&decoded[96_000 * 2..100_800 * 2]) > 0.001,
        "release is audible after the timeline"
    );
    assert!(bytes
        .windows(4)
        .any(|slice| slice == b"Info" || slice == b"Xing"));
    assert!(
        bytes.windows(4).any(|slice| slice == b"COMM"),
        "attribution stored in ID3"
    );
    assert!(
        bytes.windows(4).any(|slice| slice == b"TIT2"),
        "title stored in ID3"
    );
    assert_eq!(&bytes[..3], b"ID3");
}

#[test]
fn mp3_preserves_master_gain_and_live_mute() {
    let mut plan = plan();
    let (bytes, _) = render_song_mp3(
        &plan,
        EngineFactories::default(),
        &SongTags::default(),
        None,
    )
    .unwrap();
    let original = decode(&bytes);
    plan.master.gain_db -= 12.0;
    let (bytes, _) = render_song_mp3(
        &plan,
        EngineFactories::default(),
        &SongTags::default(),
        None,
    )
    .unwrap();
    let quiet = decode(&bytes);
    let range = 4_800 * 2..12_000 * 2;
    let ratio = rms(&quiet[range.clone()]) / rms(&original[range]);
    assert!(
        (ratio - 0.2512).abs() < 0.02,
        "no extra normalization ({ratio})"
    );
    plan.tracks[0].mute = true;
    let (bytes, frames) = render_song_mp3(
        &plan,
        EngineFactories::default(),
        &SongTags::default(),
        None,
    )
    .unwrap();
    assert!(
        frames >= plan.duration_frames,
        "muting does not shorten the song"
    );
    assert!(decode(&bytes).iter().all(|sample| sample.abs() < 0.0001));
}

#[test]
fn invalid_plans_fail_before_export() {
    let mut plan = plan();
    plan.duration_frames = u64::MAX;
    assert!(render_song_mp3(
        &plan,
        EngineFactories::default(),
        &SongTags::default(),
        None
    )
    .is_err());
}
