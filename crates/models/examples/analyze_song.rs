use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use nodaw_models::audio;
use nodaw_models::music::analysis::AnalysisModel;
use nodaw_models::music::{cqt, MusicAnalyzer, SongAnalysis, SAMPLE_RATE, SOURCES};
use nodaw_models::pack::{read_models, KIND_LYRICS, KIND_MUSIC_ANALYSIS};
use sha2::Digest as _;

#[path = "support/memory/mod.rs"]
mod memory;

fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let [root, input, ..] = arguments.as_slice() else {
        return Err("usage: analyze_song <content root> <audio> [--json <file>] [--stems <dir>] [--cqt <file>]".into());
    };
    let pack = Path::new(root).join("music-analysis");
    let models = read_models(&pack)?;
    let core = models
        .iter()
        .find(|model| model.kind == KIND_MUSIC_ANALYSIS)
        .ok_or("no music-analysis model")?;
    let lyrics = models
        .iter()
        .find(|model| model.kind == KIND_LYRICS && model.runtime_path().is_ok());
    let identities = models
        .iter()
        .map(|model| AnalysisModel {
            id: model.id.clone(),
            version: model.version.clone(),
        })
        .collect();
    let threads = option(&arguments, "--threads")
        .and_then(|value| value.parse().ok())
        .unwrap_or_else(nodaw_models::music::default_threads);
    let started = Instant::now();
    let mut lyrics_files = lyrics.map(|model| model.lyrics_files(&pack)).transpose()?;

    if let (Some(files), Some(model)) =
        (lyrics_files.as_mut(), option(&arguments, "--lyrics-model"))
    {
        files.model = model.into();
    }

    let mut analyzer = MusicAnalyzer::load(
        &core.music_analysis_files(&pack)?,
        lyrics_files.as_ref(),
        identities,
        threads,
    )?;

    eprintln!(
        "models loaded in {:.2} s ({threads} threads)",
        started.elapsed().as_secs_f64()
    );

    let bytes = std::fs::read(input).map_err(|error| format!("cannot read {input}: {error}"))?;
    let sha256: String = sha2::Sha256::digest(&bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let decode_started = Instant::now();
    let decoded = audio::decode(&bytes, 20 * 60)?;
    let stereo = audio::resample_stereo(&decoded, SAMPLE_RATE)?;

    eprintln!(
        "decoded {:.1} s of audio in {:.2} s",
        decoded.seconds(),
        decode_started.elapsed().as_secs_f64()
    );
    drop(decoded);

    if let Some(path) = option(&arguments, "--cqt") {
        let mono: Vec<f32> = stereo
            .chunks_exact(2)
            .map(|frame| 0.5 * (frame[0] + frame[1]))
            .collect();
        let mono = nodaw_dsp::sampler::wav::resample(&mono, 1, SAMPLE_RATE, cqt::SAMPLE_RATE)?;
        let frames = cqt::hybrid_cqt(&mono);
        let raw: Vec<u8> = frames
            .data
            .iter()
            .flat_map(|value| value.to_le_bytes())
            .collect();

        std::fs::write(&path, raw).map_err(|error| format!("cannot write {path}: {error}"))?;
        eprintln!(
            "CQT: {} frames × {} bins → {path}",
            frames.frames,
            cqt::BINS
        );
    }

    let cancel = AtomicBool::new(false);
    let mut last = String::new();
    let analysis_started = Instant::now();
    let result = analyzer
        .analyze(&stereo, &sha256, &cancel, &mut |stage, _, overall| {
            let line = format!("{} {:.0} %", stage.name(), overall * 100.0);

            if std::env::var("NODAW_RSS").is_ok() && !last.starts_with(stage.name()) {
                eprintln!("\n{} starts at {}", stage.name(), memory::current());
            }

            if line != last {
                eprint!("\r{line:<24}");
                last = line;
            }
        })
        .map_err(|error| error.to_string())?;

    eprintln!(
        "\ranalysed in {:.1} s",
        analysis_started.elapsed().as_secs_f64()
    );

    for (stage, seconds) in &result.timings {
        eprintln!("  {:<9} {seconds:>6.2} s", stage.name());
    }

    eprintln!("  peak RAM  {}", memory::peak());
    print_summary(&result.analysis);

    if let Some(path) = option(&arguments, "--json") {
        let json =
            serde_json::to_string_pretty(&result.analysis).map_err(|error| error.to_string())?;

        std::fs::write(&path, json).map_err(|error| format!("cannot write {path}: {error}"))?;
    }

    if let Some(dir) = option(&arguments, "--stems") {
        let dir = PathBuf::from(dir);

        std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;

        for (name, stem) in SOURCES.iter().zip(&result.stems.stems) {
            write_wav(&dir.join(format!("{name}.wav")), stem)?;
        }
    }

    Ok(())
}

fn print_summary(analysis: &SongAnalysis) {
    let grid = &analysis.grid;

    println!(
        "{:.1} s · {:.1} BPM ({}) · {}/{} · {} {} ({:.2}) · {} bars",
        analysis.duration_seconds,
        grid.tempo,
        if grid.tempo_stable {
            "stable"
        } else {
            "unstable"
        },
        grid.beats_per_bar,
        grid.beat_unit,
        analysis.key.tonic_name,
        analysis.key.mode,
        analysis.key.confidence,
        analysis.bars.len()
    );
    println!("Chords per bar:");

    for (index, chunk) in analysis.bars.chunks(8).enumerate() {
        let chords: Vec<&str> = chunk.iter().map(|bar| bar.chord.as_str()).collect();

        println!("  {:>3}: {}", index * 8 + 1, chords.join(" | "));
    }

    let lanes = ["k", "s", "h", "o", "c", "r", "t1", "t3"];
    let drums: Vec<String> = lanes
        .iter()
        .map(|lane| {
            format!(
                "{lane} {}",
                analysis
                    .drums
                    .iter()
                    .filter(|hit| hit.lane == *lane)
                    .count()
            )
        })
        .collect();

    println!("Drums: {}", drums.join(", "));
    println!(
        "Notes: bass {}, vocals {}, other {} · vocal spans {}",
        analysis.notes.bass.len(),
        analysis.notes.vocals.len(),
        analysis.notes.other.len(),
        analysis.vocal_activity.len()
    );
    println!(
        "Lyrics ({}):",
        analysis.lyrics.language.as_deref().unwrap_or("none")
    );

    for segment in analysis.lyrics.segments.iter().take(40) {
        println!(
            "  {:>6.1}–{:<6.1} {}",
            segment.start, segment.end, segment.text
        );
    }
}

fn write_wav(path: &Path, interleaved: &[f32]) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: SAMPLE_RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).map_err(|error| error.to_string())?;

    for sample in interleaved {
        writer
            .write_sample((sample.clamp(-1.0, 1.0) * 32_767.0) as i16)
            .map_err(|error| error.to_string())?;
    }

    writer.finalize().map_err(|error| error.to_string())
}

fn option(arguments: &[String], name: &str) -> Option<String> {
    arguments
        .iter()
        .position(|argument| argument == name)
        .and_then(|index| arguments.get(index + 1))
        .cloned()
}
