use std::path::Path;

use super::*;
use crate::commands::songs_export_run::{RunStats, CANCELLED};
use nodaw_dsp::fx::loudness::{LoudnessGainParams, LOUDNESS_GAIN};
use nodaw_dsp::plan::{InsertPlan, PlanEvent, PlanEventKind};

fn song(gain_db: f32) -> RenderPlan {
    let mut plan = nodaw_dsp::testing::fixture_plan();

    plan.duration_frames = 4 * 48_000;
    plan.tracks.retain(|track| track.id == "bass");
    plan.tracks[0].inserts.clear();
    plan.tracks[0].sends.clear();
    plan.tracks[0].bus = "master".into();
    plan.buses.clear();
    plan.master.gain_db = -6.0;
    plan.master.inserts = vec![InsertPlan {
        kind: LOUDNESS_GAIN.into(),
        params: serde_json::to_value(LoudnessGainParams { gain_db }).unwrap(),
    }];
    plan.automation.clear();
    plan.events = vec![
        PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track: "bass".into(),
                id: 1,
                pitch: 45,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        },
        PlanEvent {
            frame: 4 * 48_000 - 1,
            kind: PlanEventKind::NoteOff {
                track: "bass".into(),
                id: 1,
                pitch: 45,
            },
        },
    ];

    plan
}

fn request(loudness: &str, folder: &Path) -> ExportSongsRequest {
    let entry = |number: u32, title: &str, gain_db: f32| SongEntry {
        number,
        title: title.into(),
        tags: crate::commands::song_tags::SongTags {
            title: Some(title.into()),
            album: Some("Night Album".into()),
            track: Some(number),
            ..Default::default()
        },
        file_name: format!("{number:02} {title}"),
        plan: song(gain_db),
        credits: Some("Pack by Someone (CC0)".into()),
    };

    ExportSongsRequest {
        run: "test".into(),
        folder: folder.to_string_lossy().into_owned(),
        overwrite: true,
        assistant: false,
        format: "flac".into(),
        loudness: loudness.into(),
        songs: vec![
            entry(1, "Loud", 0.0),
            entry(2, "Quiet", -6.0),
            entry(3, "Mid", -2.0),
        ],
    }
}

fn run(
    request: &ExportSongsRequest,
    folder: &Path,
    format: SongFormat,
    budget_samples: usize,
    cancelled: bool,
) -> Result<(ExportSongsResult, RunStats), String> {
    let cancel = AtomicBool::new(cancelled);
    let phases = Mutex::new(Vec::new());
    let songs = SongsRun {
        request,
        folder,
        format,
        content_root: None,
        cancel: &cancel,
        budget_samples,
        covers: Default::default(),
    };
    let exported = songs.export(&|index, phase| phases.lock().unwrap().push((index, phase)));

    assert!(
        exported.is_err()
            || phases
                .lock()
                .unwrap()
                .contains(&(request.songs.len() - 1, "done"))
    );

    exported
}

fn spread(files: &[SongFile]) -> f32 {
    let values: Vec<f32> = files
        .iter()
        .filter_map(|file| file.loud_sections_lufs)
        .collect();

    values.iter().copied().fold(f32::MIN, f32::max)
        - values.iter().copied().fold(f32::MAX, f32::min)
}

#[test]
fn songs_export_to_one_folder_with_their_names_and_tags_and_match_their_loud_sections() {
    let folder = tempfile::tempdir().unwrap();
    let (own, own_stats) = run(
        &request("own", folder.path()),
        folder.path(),
        SongFormat::Flac,
        usize::MAX,
        false,
    )
    .unwrap();

    assert!(
        spread(&own.files) > 5.0,
        "the songs differ as mastered: {}",
        spread(&own.files)
    );
    assert_eq!(own.reference_lufs, None);
    assert_eq!((own_stats.renders, own_stats.peak_kept_samples), (3, 0));

    let (matched, _) = run(
        &request("match", folder.path()),
        folder.path(),
        SongFormat::Flac,
        usize::MAX,
        false,
    )
    .unwrap();
    let names: Vec<String> = matched
        .files
        .iter()
        .map(|file| {
            Path::new(&file.path)
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned()
        })
        .collect();

    assert_eq!(names, vec!["01 Loud.flac", "02 Quiet.flac", "03 Mid.flac"]);
    assert!(
        spread(&matched.files) <= 1.0,
        "loud sections within 1 LU: {}",
        spread(&matched.files)
    );
    assert_eq!(matched.files[2].match_db, 0.0);
    assert!(matched.files[0].match_db < -1.0 && matched.files[1].match_db > 1.0);

    let flac = std::fs::read(&matched.files[1].path).unwrap();
    let text = String::from_utf8_lossy(&flac);

    assert!(
        text.contains("TITLE=Quiet")
            && text.contains("ALBUM=Night Album")
            && text.contains("TRACKNUMBER=2")
    );
}

#[test]
fn matching_keeps_no_more_pcm_than_its_budget_and_renders_again_instead() {
    let folder = tempfile::tempdir().unwrap();
    let song_samples = 4 * 48_000 * 2;
    let (all, roomy) = run(
        &request("match", folder.path()),
        folder.path(),
        SongFormat::Wav,
        usize::MAX,
        false,
    )
    .unwrap();
    let (none, tight) = run(
        &request("match", folder.path()),
        folder.path(),
        SongFormat::Wav,
        0,
        false,
    )
    .unwrap();
    let (one, single) = run(
        &request("match", folder.path()),
        folder.path(),
        SongFormat::Wav,
        song_samples,
        false,
    )
    .unwrap();

    assert!(roomy.peak_kept_samples >= 3 * song_samples);
    assert_eq!(tight.peak_kept_samples, 0);
    assert!(single.peak_kept_samples <= song_samples);
    assert_eq!(tight.renders, roomy.renders + 3);
    assert!(spread(&none.files) <= 1.0 && spread(&one.files) <= 1.0);
    assert_eq!(
        all.files
            .iter()
            .map(|file| file.match_db)
            .collect::<Vec<_>>(),
        none.files
            .iter()
            .map(|file| file.match_db)
            .collect::<Vec<_>>()
    );
}

#[test]
fn a_song_the_loudness_stage_cannot_lift_far_enough_stays_valid_and_is_reported() {
    let folder = tempfile::tempdir().unwrap();
    let mut songs = request("match", folder.path());

    songs.songs[1].plan.tracks[0].gain_db = -24.0;

    if let PlanEventKind::NoteOn { velocity, .. } = &mut songs.songs[1].plan.events[0].kind {
        *velocity = 4;
    }

    songs.songs[1].plan.master.inserts[0].params =
        serde_json::to_value(LoudnessGainParams { gain_db: 22.0 }).unwrap();

    let (exported, _) = run(&songs, folder.path(), SongFormat::Wav, usize::MAX, false).unwrap();

    assert!(
        (exported.files[1].match_db - 2.0).abs() < 1e-3,
        "{}",
        exported.files[1].match_db
    );
    assert!(
        exported
            .warnings
            .iter()
            .any(|warning| warning.starts_with("Quiet: its loud sections stay")),
        "{:?} {:?} {:?}",
        exported.reference_lufs,
        exported
            .files
            .iter()
            .map(|file| file.loud_sections_lufs)
            .collect::<Vec<_>>(),
        exported.warnings
    );
}

#[test]
fn a_cancelled_export_writes_nothing_and_unsafe_names_stay_in_the_folder() {
    let folder = tempfile::tempdir().unwrap();
    let mut unsafe_request = request("own", folder.path());

    unsafe_request.songs.truncate(1);
    unsafe_request.songs[0].file_name = "../../escape".into();

    let (written, _) = run(&unsafe_request, folder.path(), SongFormat::Wav, 0, false).unwrap();

    assert_eq!(
        Path::new(&written.files[0].path),
        folder.path().join("escape.wav")
    );

    let cancelled = run(
        &request("own", folder.path()),
        folder.path(),
        SongFormat::Wav,
        0,
        true,
    );

    assert_eq!(cancelled.err().as_deref(), Some(CANCELLED));
    assert!(!folder.path().join("01 Loud.wav").exists());
}

#[test]
fn a_cancel_reaches_its_own_run_even_before_it_starts() {
    export_cancel_songs(CancelSongsRequest {
        run: "later".into(),
    });

    assert!(run_flag("later").load(Ordering::Relaxed));
    assert!(!run_flag("another").load(Ordering::Relaxed));
    finish_run("later");
    finish_run("another");
    assert!(!run_flag("later").load(Ordering::Relaxed));
}

#[test]
fn an_mp3_names_its_title_album_and_track() {
    let entry = &request("own", Path::new("/")).songs[1];
    let bytes = SongFormat::Mp3
        .encode(&vec![0.1; 48_000 * 2], entry, None, &mut Default::default())
        .unwrap();
    let file = lofty::probe::Probe::new(std::io::Cursor::new(bytes))
        .guess_file_type()
        .unwrap()
        .read()
        .unwrap();
    let tag = lofty::file::TaggedFileExt::tag(&file, lofty::tag::TagType::Id3v2).unwrap();

    assert_eq!(lofty::tag::Accessor::title(tag).as_deref(), Some("Quiet"));
    assert_eq!(
        lofty::tag::Accessor::album(tag).as_deref(),
        Some("Night Album")
    );
    assert_eq!(lofty::tag::Accessor::track(tag), Some(2));
    assert!(
        lofty::file::AudioFile::properties(&file)
            .duration()
            .as_millis()
            >= 900
    );
}

#[test]
fn an_export_without_overwrite_refuses_to_replace_a_file_before_and_while_rendering() {
    let folder = tempfile::tempdir().unwrap();
    let mut request = request("own", folder.path());

    request.overwrite = false;
    assert!(super::check_targets(folder.path(), SongFormat::Flac, &request).is_ok());

    std::fs::write(folder.path().join("02 Quiet.flac"), b"kept").unwrap();

    let refused = super::check_targets(folder.path(), SongFormat::Flac, &request).unwrap_err();

    assert!(refused.to_string().contains("02 Quiet.flac"));

    let refused = run(&request, folder.path(), SongFormat::Flac, usize::MAX, false).unwrap_err();

    assert!(refused.contains("02 Quiet.flac"), "{refused}");
    assert_eq!(
        std::fs::read(folder.path().join("02 Quiet.flac")).unwrap(),
        b"kept"
    );
}

#[test]
fn songs_keep_the_part_after_a_dot_and_never_share_a_file() {
    let folder = tempfile::tempdir().unwrap();
    let mut request = request("own", folder.path());

    request.overwrite = false;
    request.songs[0].file_name = "Mix.A".into();
    request.songs[1].file_name = "Mix.B".into();

    assert_eq!(super::song_file_name("Mix.A", SongFormat::Mp3), "Mix.A.mp3");
    assert_eq!(
        super::song_file_name("../x/Take.mp3", SongFormat::Mp3),
        "Take.mp3"
    );
    assert!(super::check_targets(folder.path(), SongFormat::Mp3, &request).is_ok());

    request.songs[1].file_name = "mix.a".into();

    let refused = super::check_targets(folder.path(), SongFormat::Mp3, &request).unwrap_err();

    assert!(refused.to_string().contains("two songs"), "{refused}");
}
