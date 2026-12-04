use std::path::Path;
use std::sync::atomic::AtomicBool;

use nodaw_models::music::analysis::{CleanVocalRegion, SongAnalysis, TimeSpan};
use nodaw_models::music::{
    default_threads, Control, VocalSeparator, CLEAN_VOCALS_VERSION, PIPELINE_VERSION,
};
use nodaw_models::pack::KIND_VOCAL_SEPARATION;

use super::installed_model;
use crate::filesystem::{atomic_write, read_binary_file};
use crate::persistence::workspace_files::{workspace_file_store, WorkspaceBlobs};

const MARGIN_SECONDS: f64 = 2.0;
const MAX_SECONDS: usize = 20 * 60;

pub fn pending_spans(
    requested: &[TimeSpan],
    stored: &[CleanVocalRegion],
    duration: f64,
    usable: impl Fn(&CleanVocalRegion) -> bool,
) -> Vec<TimeSpan> {
    let stored: Vec<&CleanVocalRegion> = stored.iter().filter(|region| usable(region)).collect();
    let mut spans: Vec<TimeSpan> = requested
        .iter()
        .filter(|span| span.end > span.start)
        .map(|span| TimeSpan {
            start: (span.start - MARGIN_SECONDS).max(0.0),
            end: (span.end + MARGIN_SECONDS).min(duration),
        })
        .filter(|span| {
            !stored
                .iter()
                .any(|region| region.start <= span.start && span.end <= region.end)
        })
        .collect();

    spans.sort_by(|left, right| left.start.total_cmp(&right.start));

    let mut merged: Vec<TimeSpan> = Vec::new();

    for span in spans {
        match merged.last_mut() {
            Some(last) if span.start <= last.end => last.end = last.end.max(span.end),
            _ => merged.push(span),
        }
    }

    merged
        .into_iter()
        .map(|span| {
            let overlapping: Vec<&CleanVocalRegion> = stored
                .iter()
                .copied()
                .filter(|region| region.start < span.end && span.start < region.end)
                .collect();

            TimeSpan {
                start: overlapping
                    .iter()
                    .map(|region| region.start)
                    .fold(span.start, f64::min),
                end: overlapping
                    .iter()
                    .map(|region| region.end)
                    .fold(span.end, f64::max),
            }
        })
        .collect()
}

pub fn identity(root: &Path) -> Result<String, String> {
    let installed = installed_model(root, KIND_VOCAL_SEPARATION)?;

    Ok(format!(
        "{}@{}/{}",
        installed.identity.model_id, installed.identity.model_version, CLEAN_VOCALS_VERSION
    ))
}

pub fn usable(region: &CleanVocalRegion, model: &str, dir: &Path) -> bool {
    region.model == model
        && std::fs::read(dir.join(file_name(region)))
            .is_ok_and(|bytes| crate::format::workspace_files::sha256_hex(&bytes) == region.sha256)
}

pub fn separate(
    sha256: &str,
    spans: &[TimeSpan],
    root: &Path,
    cancel: &AtomicBool,
    report: &mut dyn FnMut(f32),
) -> Result<(), String> {
    let store = workspace_file_store();
    let mut analysis: SongAnalysis = store
        .analysis(sha256)
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .ok_or("analyze the take first")?;
    let model = identity(root)?;
    let dir = store.derived(sha256).ok_or("not a file hash")?;
    let pending = pending_spans(
        spans,
        &analysis.stems.vocals_clean,
        analysis.duration_seconds,
        |region| usable(region, &model, &dir),
    );

    if pending.is_empty() {
        return Ok(());
    }

    let installed = installed_model(root, KIND_VOCAL_SEPARATION)?;
    let mut separator = VocalSeparator::load(
        &installed
            .entry
            .vocal_separation_files(&installed.directory)?,
        default_threads(),
    )?;
    let rate = separator.sample_rate();
    let path = store.path(sha256).ok_or("not a file hash")?;
    let (bytes, _) = read_binary_file(&path, Some(crate::format::MAX_WORKSPACE_FILE_BYTES as u64))
        .map_err(|error| format!("cannot read the file: {error}"))?;
    let stereo = nodaw_models::audio::resample_stereo(
        &nodaw_models::audio::decode_cancellable(&bytes, MAX_SECONDS, cancel)?,
        rate,
    )?;
    let total: f64 = pending.iter().map(|span| span.end - span.start).sum();
    let mut done = 0.0;

    crate::filesystem::ensure_directory(&dir).map_err(|error| error.to_string())?;

    for span in &pending {
        let from = ((span.start * f64::from(rate)) as usize).min(stereo.len() / 2);
        let to = ((span.end * f64::from(rate)) as usize).clamp(from, stereo.len() / 2);
        let share = ((span.end - span.start) / total.max(1e-9)) as f32;
        let offset = (done / total.max(1e-9)) as f32;
        let mut control = Control::new(cancel, |fraction| report(offset + share * fraction));
        let vocal = separator
            .separate(&stereo[2 * from..2 * to], &mut control)
            .map_err(|error| error.to_string())?;
        let flac = crate::commands::format_export::encode_flac(&vocal, rate, None, None)?;
        let region = CleanVocalRegion {
            start: span.start,
            end: span.end,
            sha256: crate::format::workspace_files::sha256_hex(&flac),
            model: model.clone(),
        };

        atomic_write(&dir.join(file_name(&region)), &flac).map_err(|error| error.to_string())?;

        let superseded = replace_region(&mut analysis, region);

        analysis.vocal_separation = separation_of(&analysis).into();
        store.write_analysis(
            sha256,
            PIPELINE_VERSION,
            &serde_json::to_vec(&analysis).map_err(|error| error.to_string())?,
        )?;

        for name in superseded {
            let _ = std::fs::remove_file(dir.join(name));
        }

        done += span.end - span.start;
    }

    Ok(())
}

pub fn file_name(region: &CleanVocalRegion) -> String {
    format!(
        "vocals.clean.{}-{}.{}.flac",
        (region.start * 1000.0).round() as u64,
        (region.end * 1000.0).round() as u64,
        region.sha256.get(..8).unwrap_or("00000000")
    )
}

fn replace_region(analysis: &mut SongAnalysis, region: CleanVocalRegion) -> Vec<String> {
    let regions = &mut analysis.stems.vocals_clean;
    let new_name = file_name(&region);
    let superseded = regions
        .iter()
        .filter(|old| region.start <= old.start && old.end <= region.end)
        .map(file_name)
        .filter(|name| *name != new_name)
        .collect();

    regions.retain(|old| !(region.start <= old.start && old.end <= region.end));
    regions.push(region);
    regions.sort_by(|left, right| left.start.total_cmp(&right.start));

    superseded
}

fn separation_of(analysis: &SongAnalysis) -> &'static str {
    let regions = &analysis.stems.vocals_clean;
    let covered = |span: &TimeSpan| {
        regions
            .iter()
            .any(|region| region.start <= span.start && span.end <= region.end)
    };
    let sung = &analysis.vocal_activity;

    if regions.is_empty() {
        return "demucs";
    }

    if !sung.is_empty() && sung.iter().all(covered) {
        "clean"
    } else {
        "partly-clean"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn span(start: f64, end: f64) -> TimeSpan {
        TimeSpan { start, end }
    }

    fn region(start: f64, end: f64) -> CleanVocalRegion {
        CleanVocalRegion {
            start,
            end,
            sha256: String::new(),
            model: "kim@1/1".into(),
        }
    }

    #[test]
    fn spans_get_context_merge_and_skip_what_is_stored() {
        let pending = pending_spans(
            &[
                span(10.0, 20.0),
                span(21.0, 30.0),
                span(50.0, 60.0),
                span(100.0, 101.0),
            ],
            &[region(47.0, 63.0)],
            102.0,
            |_| true,
        );

        assert_eq!(pending, vec![span(8.0, 32.0), span(98.0, 102.0)]);
    }

    #[test]
    fn a_span_overlapping_a_stored_region_grows_over_it() {
        let pending = pending_spans(&[span(30.0, 40.0)], &[region(20.0, 34.0)], 200.0, |_| true);

        assert_eq!(pending, vec![span(20.0, 42.0)]);
    }

    #[test]
    fn a_region_of_another_model_or_without_its_file_is_separated_again() {
        let dir = std::env::temp_dir().join(format!("nodaw-clean-{}", std::process::id()));
        let flac = b"fLaC clean vocal".to_vec();
        let mut kept = region(10.0, 20.0);

        kept.sha256 = crate::format::workspace_files::sha256_hex(&flac);
        std::fs::create_dir_all(&dir).expect("dir");
        std::fs::write(dir.join(file_name(&kept)), &flac).expect("file");

        assert!(usable(&kept, "kim@1/1", &dir));
        assert!(!usable(&kept, "kim@2/1", &dir));
        assert!(!usable(&region(30.0, 40.0), "kim@1/1", &dir));
        assert_eq!(
            pending_spans(
                &[span(13.0, 17.0)],
                std::slice::from_ref(&kept),
                60.0,
                |region| usable(region, "kim@2/1", &dir)
            ),
            vec![span(11.0, 19.0)]
        );

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn replacing_regions_names_the_files_to_drop_after_the_commit() {
        let mut analysis: SongAnalysis = serde_json::from_str(include_str!(
            "../../../tests/Support/Takes/Fixtures/rock-band.analysis.json"
        ))
        .expect("fixture");
        let mut old = region(10.0, 20.0);
        let mut new = region(8.0, 22.0);

        old.sha256 = "a".repeat(64);
        new.sha256 = "b".repeat(64);
        analysis.stems.vocals_clean = vec![old.clone(), region(40.0, 50.0)];

        assert_eq!(
            replace_region(&mut analysis, new.clone()),
            vec![file_name(&old)]
        );
        assert_eq!(analysis.stems.vocals_clean.len(), 2);
        assert_ne!(file_name(&old), file_name(&new));
    }
}
