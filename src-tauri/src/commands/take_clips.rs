use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use nodaw_models::music::analysis::CleanVocalRegion;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::commands::listen_cancel::ListenCancels;
use crate::persistence::workspace_files::{workspace_file_store, WorkspaceBlobs};
use crate::security::error::CommandError;

const MAX_BEATS: usize = 7_201;
const MAX_SECONDS: f64 = 30.0 * 60.0;
const MAX_SEMITONES: f64 = 24.0;
const MAX_RATIO: f64 = 8.0;
const MARGIN_SECONDS: f64 = 1.0;
const MAX_STEM_SECONDS: usize = 20 * 60;
const WAIT_STEP: Duration = Duration::from_millis(20);
const RATE: f64 = 48_000.0;
const ORIGINAL: &str = "original";

static PREPARING: Mutex<()> = Mutex::new(());

#[derive(Default)]
pub struct TakeClipCancels(ListenCancels);

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrepareClipRequest {
    #[serde(skip_serializing)]
    pub cancel_id: String,
    pub sha256: String,
    pub file: String,
    pub source_sha256: String,
    pub file_start_seconds: f64,
    pub source_beats: Vec<f64>,
    pub target_beats: Vec<f64>,
    pub semitones: f64,
    pub keep_formants: bool,
    // Not serialized when off (so left out of the hash): clips prepared before keep their files.
    #[serde(default, skip_serializing_if = "is_false")]
    pub reverse: bool,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedClip {
    pub path: String,
    pub frames: u64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelClipRequest {
    pub cancel_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourcesRequest {
    pub sha256: String,
}

#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TakeSources {
    pub stems: Vec<StemSource>,
    pub clean: Vec<CleanVocalRegion>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StemSource {
    pub name: String,
    pub sha256: String,
}

#[tauri::command(rename = "takes.prepare_clip", async)]
pub fn takes_prepare_clip(
    cancels: State<'_, TakeClipCancels>,
    request: PrepareClipRequest,
) -> Result<PreparedClip, CommandError> {
    let flag = cancels.0.start(&request.cancel_id);
    let result = crate::background::run(crate::background::Priority::Normal, || {
        prepare(&request, &flag)
    });

    cancels.0.finish(&request.cancel_id);

    result.map_err(CommandError::service)
}

#[tauri::command(rename = "takes.cancel_clip")]
pub fn takes_cancel_clip(cancels: State<'_, TakeClipCancels>, request: CancelClipRequest) {
    cancels.0.cancel(&request.cancel_id);
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClipPeaksRequest {
    pub path: String,
    pub points: usize,
}

#[tauri::command(rename = "takes.clip_peaks", async)]
pub fn takes_clip_peaks(
    request: ClipPeaksRequest,
) -> Result<crate::commands::music_analysis::StemPeaks, CommandError> {
    let clip = crate::plugin_host::take_clips()
        .load(&request.path)
        .map_err(CommandError::service)?;
    let points = request.points.clamp(1, 4096);

    Ok(crate::commands::music_analysis::StemPeaks::new(
        clip.frames as f64 / RATE,
        crate::commands::music_analysis::peaks(&clip.data, points),
    ))
}

#[tauri::command(rename = "takes.sources", async)]
pub fn takes_sources(request: SourcesRequest) -> Result<TakeSources, CommandError> {
    let store = workspace_file_store();
    let dir = store
        .derived(&request.sha256)
        .ok_or_else(|| CommandError::service("not a file hash"))?;
    let analysis = store
        .analysis(&request.sha256)
        .and_then(|bytes| serde_json::from_slice::<nodaw_models::music::SongAnalysis>(&bytes).ok());

    Ok(analysis.map_or_else(TakeSources::default, |analysis| sources(&analysis, &dir)))
}

fn sources(analysis: &nodaw_models::music::SongAnalysis, dir: &Path) -> TakeSources {
    let files = &analysis.stems;
    let stems = [
        ("drums", &files.drums),
        ("bass", &files.bass),
        ("other", &files.other),
        ("vocals", &files.vocals),
    ]
    .into_iter()
    .filter(|(name, sha256)| {
        content_hash(&dir.join(format!("{name}.flac"))).as_deref() == Some(sha256.as_str())
    })
    .map(|(name, sha256)| StemSource {
        name: name.into(),
        sha256: sha256.clone(),
    })
    .collect();
    let clean = files
        .vocals_clean
        .iter()
        .filter(|region| {
            content_hash(&dir.join(crate::models::clean_vocal_file_name(region))).as_deref()
                == Some(region.sha256.as_str())
        })
        .cloned()
        .collect();

    TakeSources { stems, clean }
}

type Hashes = HashMap<PathBuf, (u64, SystemTime, String)>;

fn content_hash(path: &Path) -> Option<String> {
    static HASHES: Mutex<Option<Hashes>> = Mutex::new(None);

    let metadata = std::fs::metadata(path).ok()?;
    let stamp = (metadata.len(), metadata.modified().ok()?);
    let mut hashes = HASHES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let known = hashes.get_or_insert_with(HashMap::new);

    if let Some((len, modified, hash)) = known.get(path) {
        if (*len, *modified) == stamp {
            return Some(hash.clone());
        }
    }

    let hash = crate::format::workspace_files::sha256_hex(&std::fs::read(path).ok()?);

    if known.len() >= 512 {
        known.clear();
    }

    known.insert(path.to_path_buf(), (stamp.0, stamp.1, hash.clone()));

    Some(hash)
}

pub fn clip_hash(request: &PrepareClipRequest) -> String {
    let mut hasher = Sha256::new();

    hasher.update(serde_json::to_vec(request).unwrap_or_default());
    hasher.update(nodaw_models::music::PIPELINE_VERSION.to_le_bytes());
    hasher.update(nodaw_dsp::warp::WARP_VERSION.to_le_bytes());

    format!("{:x}", hasher.finalize())
}

fn prepare(request: &PrepareClipRequest, cancel: &AtomicBool) -> Result<PreparedClip, String> {
    check(request)?;

    let cancelled = || cancel.load(Ordering::Relaxed);
    let store = crate::plugin_host::take_clips();
    let hash = clip_hash(request);
    let _turn = loop {
        if cancelled() {
            return Err("cancelled".into());
        }

        match PREPARING.try_lock() {
            Ok(turn) => break turn,
            Err(std::sync::TryLockError::Poisoned(poisoned)) => break poisoned.into_inner(),
            Err(std::sync::TryLockError::WouldBlock) => std::thread::sleep(WAIT_STEP),
        }
    };

    if let Some(frames) = store.verify(&hash) {
        store.touch(&hash);

        return Ok(PreparedClip {
            path: store.path_of(&hash),
            frames,
            elapsed_ms: 0,
        });
    }

    let started = Instant::now();
    let files = workspace_file_store();
    let path = if request.file == ORIGINAL {
        files.path(&request.sha256)
    } else {
        files
            .derived(&request.sha256)
            .map(|dir| dir.join(&request.file))
    }
    .ok_or("not a file hash")?;
    let bytes = std::fs::read(path)
        .map_err(|_| format!("the take's {} is not on this computer", request.file))?;

    if crate::format::workspace_files::sha256_hex(&bytes) != request.source_sha256 {
        return Err(format!(
            "the take's {} changed since its analysis; it is read again",
            request.file
        ));
    }

    let decoded = nodaw_models::audio::decode_cancellable(&bytes, MAX_STEM_SECONDS, cancel)?;

    drop(bytes);
    check_source(request, decoded.seconds())?;

    let interleaved = render(request, decoded, &cancelled)?;
    let mut writer = store.writer(&hash)?;

    writer.write(&interleaved)?;

    let frames = writer.commit()?;
    let elapsed_ms = started.elapsed().as_millis() as u64;

    log::info!(
        "prepared a {:.1} s take clip in {elapsed_ms} ms",
        frames as f64 / RATE
    );

    Ok(PreparedClip {
        path: store.path_of(&hash),
        frames,
        elapsed_ms,
    })
}

fn render(
    request: &PrepareClipRequest,
    decoded: nodaw_models::audio::Decoded,
    cancelled: &dyn Fn() -> bool,
) -> Result<Vec<f32>, String> {
    let first = request.source_beats[0] - request.file_start_seconds;
    let last = request.source_beats[request.source_beats.len() - 1] - request.file_start_seconds;
    let from = (first - MARGIN_SECONDS).max(0.0);
    let to = (last + MARGIN_SECONDS).min(decoded.seconds());
    let frame = |seconds: f64| {
        ((seconds * f64::from(decoded.rate)) as usize * 2).min(decoded.samples.len())
    };
    let window = nodaw_models::audio::Decoded {
        samples: decoded.samples[frame(from)..frame(to).max(frame(from))].to_vec(),
        rate: decoded.rate,
    };

    drop(decoded);

    let stereo = if window.rate == 48_000 {
        window.samples
    } else {
        nodaw_models::audio::resample_stereo(&window, 48_000)?
    };
    let left: Vec<f32> = stereo.iter().step_by(2).copied().collect();
    let right: Vec<f32> = stereo.iter().skip(1).step_by(2).copied().collect();
    let offset = request.file_start_seconds + from;
    let source: Vec<f64> = request
        .source_beats
        .iter()
        .map(|seconds| (seconds - offset) * RATE)
        .collect();
    let target: Vec<f64> = request
        .target_beats
        .iter()
        .map(|seconds| seconds * RATE)
        .collect();
    let [mut left, mut right] = nodaw_dsp::warp::warp(
        &nodaw_dsp::warp::Warp {
            left: &left,
            right: &right,
            source: &source,
            target: &target,
            semitones: request.semitones as f32,
            keep_formants: request.keep_formants,
        },
        cancelled,
    )?;

    if request.reverse {
        left.reverse();
        right.reverse();
    }

    Ok(left
        .iter()
        .zip(&right)
        .flat_map(|(left, right)| [*left, *right])
        .collect())
}

fn check(request: &PrepareClipRequest) -> Result<(), String> {
    let ascending = |beats: &[f64]| {
        beats.iter().all(|beat| beat.is_finite() && *beat >= 0.0)
            && beats.windows(2).all(|pair| pair[1] > pair[0])
    };

    if !crate::format::workspace_files::is_sha256(&request.sha256)
        || !crate::format::workspace_files::is_sha256(&request.source_sha256)
    {
        return Err("not a file hash".into());
    }

    let original = request.file == ORIGINAL;

    if !original && !crate::format::workspace_files::is_take_stem_file(&request.file) {
        return Err(format!("`{}` is not a stem file", request.file));
    }

    if original && request.source_sha256 != request.sha256 {
        return Err("the take's own file is its own source".into());
    }

    if request.source_beats.len() < 2
        || request.source_beats.len() > MAX_BEATS
        || request.source_beats.len() != request.target_beats.len()
        || !ascending(&request.source_beats)
        || !ascending(&request.target_beats)
        || request.target_beats[0] != 0.0
    {
        return Err("a clip needs the same ascending beats in the take and in the song".into());
    }

    if request.target_beats[request.target_beats.len() - 1] > MAX_SECONDS
        || request.source_beats[request.source_beats.len() - 1] > MAX_STEM_SECONDS as f64
    {
        return Err(
            "a clip is at most 30 minutes long and reads at most 20 minutes of a take".into(),
        );
    }

    let steep = request
        .source_beats
        .windows(2)
        .zip(request.target_beats.windows(2))
        .any(|(source, target)| {
            let ratio = (source[1] - source[0]) / (target[1] - target[0]);

            !(1.0 / MAX_RATIO..=MAX_RATIO).contains(&ratio)
        });

    if steep {
        return Err(format!(
            "a clip stretches each beat at most {MAX_RATIO}× either way"
        ));
    }

    if !request.semitones.is_finite() || request.semitones.abs() > MAX_SEMITONES {
        return Err(format!("transpose within ±{MAX_SEMITONES} semitones"));
    }

    if !request.file_start_seconds.is_finite()
        || request.file_start_seconds < 0.0
        || request.file_start_seconds > request.source_beats[0] + MARGIN_SECONDS
    {
        return Err("the stem file must start before the clip".into());
    }

    Ok(())
}

fn check_source(request: &PrepareClipRequest, seconds: f64) -> Result<(), String> {
    let first = request.source_beats[0] - request.file_start_seconds;
    let last = request.source_beats[request.source_beats.len() - 1] - request.file_start_seconds;
    let as_is = request.source_beats.len() == 2
        && (request.source_beats[1] - request.source_beats[0] - request.target_beats[1]).abs()
            < 1e-6;

    if as_is && first >= seconds {
        return Err(format!(
            "the clip starts at {first:.1} s of the take's {} ({seconds:.1} s)",
            request.file
        ));
    }

    if !as_is && last > seconds + MARGIN_SECONDS {
        return Err(format!(
            "the clip reaches {last:.1} s of the take's {} ({seconds:.1} s)",
            request.file
        ));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> PrepareClipRequest {
        PrepareClipRequest {
            cancel_id: "a".into(),
            sha256: "a".repeat(64),
            file: "vocals.flac".into(),
            source_sha256: "b".repeat(64),
            file_start_seconds: 0.0,
            source_beats: vec![10.0, 10.6, 11.2],
            target_beats: vec![0.0, 0.5, 1.0],
            semitones: 2.0,
            keep_formants: true,
            reverse: false,
        }
    }

    #[test]
    fn refuses_what_is_not_a_clip() {
        assert!(check(&request()).is_ok());

        for broken in [
            PrepareClipRequest {
                file: "../x.flac".into(),
                ..request()
            },
            PrepareClipRequest {
                file: "vocals.clean.../a.flac".into(),
                ..request()
            },
            PrepareClipRequest {
                source_sha256: "x".into(),
                ..request()
            },
            PrepareClipRequest {
                source_beats: vec![10.0, 9.0, 11.0],
                ..request()
            },
            PrepareClipRequest {
                target_beats: vec![0.1, 0.5, 1.0],
                ..request()
            },
            PrepareClipRequest {
                semitones: 30.0,
                ..request()
            },
            PrepareClipRequest {
                file_start_seconds: 20.0,
                ..request()
            },
            PrepareClipRequest {
                source_beats: vec![0.0, 1e12],
                target_beats: vec![0.0, 1.0],
                ..request()
            },
            PrepareClipRequest {
                source_beats: vec![0.0, 100.0],
                target_beats: vec![0.0, 1.0],
                ..request()
            },
        ] {
            assert!(check(&broken).is_err(), "{broken:?}");
        }

        let original = PrepareClipRequest {
            file: "original".into(),
            source_sha256: "a".repeat(64),
            source_beats: vec![10.0, 70.0],
            target_beats: vec![0.0, 60.0],
            semitones: 0.0,
            ..request()
        };

        assert!(check(&original).is_ok());
        assert!(
            check(&PrepareClipRequest {
                source_sha256: "b".repeat(64),
                ..original.clone()
            })
            .is_err(),
            "the take's own file is its own source"
        );
        assert!(
            check_source(&original, 20.0).is_ok(),
            "a clip played as it is ends where the file does"
        );
        assert!(
            check_source(&original, 9.0).is_err(),
            "it starts inside the file"
        );
        assert!(check_source(&request(), 10.5).is_ok());
        assert!(
            check_source(&request(), 5.0).is_err(),
            "beats past the file's end"
        );
    }

    #[test]
    fn the_hash_follows_the_clip_and_its_source_not_its_cancel_id() {
        let other_id = PrepareClipRequest {
            cancel_id: "b".into(),
            ..request()
        };
        let other_pitch = PrepareClipRequest {
            semitones: 3.0,
            ..request()
        };
        let other_source = PrepareClipRequest {
            source_sha256: "c".repeat(64),
            ..request()
        };

        let reversed = PrepareClipRequest {
            reverse: true,
            ..request()
        };
        let mut unversioned = serde_json::to_value(request()).unwrap();

        unversioned.as_object_mut().unwrap().remove("reverse");

        assert_eq!(
            serde_json::to_value(request()).unwrap(),
            unversioned,
            "a forward clip hashes as before reverse existed"
        );
        assert_ne!(clip_hash(&request()), clip_hash(&reversed));
        assert_eq!(clip_hash(&request()), clip_hash(&other_id));
        assert_ne!(clip_hash(&request()), clip_hash(&other_pitch));
        assert_ne!(clip_hash(&request()), clip_hash(&other_source));
    }

    #[test]
    fn a_cancelled_preparation_stops_before_its_turn() {
        let flag = AtomicBool::new(true);
        let _held = PREPARING
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        assert_eq!(prepare(&request(), &flag).unwrap_err(), "cancelled");
    }

    #[test]
    fn only_files_with_their_recorded_hash_are_sources() {
        let folder = tempfile::tempdir().unwrap();
        let dir = folder.path();
        std::fs::write(dir.join("vocals.flac"), b"fLaC vocals").unwrap();
        std::fs::write(dir.join("drums.flac"), b"fLaC drums, regenerated").unwrap();

        let clean = CleanVocalRegion {
            start: 1.0,
            end: 9.0,
            sha256: crate::format::workspace_files::sha256_hex(b"fLaC clean"),
            model: "vocal-separation/mel-roformer@other/1".into(),
        };
        let gone = CleanVocalRegion {
            start: 20.0,
            end: 30.0,
            sha256: "d".repeat(64),
            model: clean.model.clone(),
        };

        std::fs::write(
            dir.join(crate::models::clean_vocal_file_name(&clean)),
            b"fLaC clean",
        )
        .unwrap();

        let mut analysis: nodaw_models::music::SongAnalysis = serde_json::from_str(
            &crate::persistence::project_store::tests_support::analysis_json(&"e".repeat(64)),
        )
        .unwrap();

        analysis.stems.vocals = crate::format::workspace_files::sha256_hex(b"fLaC vocals");
        analysis.stems.drums = crate::format::workspace_files::sha256_hex(b"fLaC drums");
        analysis.stems.vocals_clean = vec![clean.clone(), gone];

        let found = sources(&analysis, dir);

        assert_eq!(
            found.stems,
            vec![StemSource {
                name: "vocals".into(),
                sha256: analysis.stems.vocals.clone()
            }]
        );
        assert_eq!(
            found.clean,
            vec![clean],
            "a region of another model still plays; a missing one does not"
        );
    }

    #[test]
    fn a_reversed_clip_plays_the_bars_backwards() {
        let frames = 96_000;
        let samples: Vec<f32> = (0..frames)
            .flat_map(|frame| {
                let at = frame as f32 / frames as f32;

                [at * 0.5, (1.0 - at) * 0.5]
            })
            .collect();
        let decoded = || nodaw_models::audio::Decoded {
            samples: samples.clone(),
            rate: 48_000,
        };
        let forward = PrepareClipRequest {
            file: "original".into(),
            source_sha256: "a".repeat(64),
            source_beats: vec![0.5, 1.5],
            target_beats: vec![0.0, 1.0],
            semitones: 0.0,
            keep_formants: false,
            ..request()
        };
        let never = || false;
        let ahead = render(&forward, decoded(), &never).unwrap();
        let back = render(
            &PrepareClipRequest {
                reverse: true,
                ..forward.clone()
            },
            decoded(),
            &never,
        )
        .unwrap();
        let mean = |clip: &[f32], channel: usize, from: usize, to: usize| {
            (from..to)
                .map(|frame| clip[frame * 2 + channel])
                .sum::<f32>()
                / (to - from) as f32
        };
        let length = back.len() / 2;

        assert_eq!(back.len(), ahead.len());
        assert_eq!(length, 48_000, "one second of song");
        assert!(mean(&ahead, 0, 1_000, 5_000) < mean(&ahead, 0, 43_000, 47_000));
        assert!(mean(&back, 0, 1_000, 5_000) > mean(&back, 0, 43_000, 47_000));

        for frame in [0, 1, 24_000, length - 1] {
            assert_eq!(back[frame * 2], ahead[(length - 1 - frame) * 2]);
            assert_eq!(back[frame * 2 + 1], ahead[(length - 1 - frame) * 2 + 1]);
        }
    }
}
