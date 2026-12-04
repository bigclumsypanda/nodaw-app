mod layers;

use std::path::{Path, PathBuf};
use std::time::Instant;

use nodaw_dsp::sampler::level::{ReferenceLevel, DRUM_PITCHES, MELODIC_PITCHES, PROBE_GAIN_DB};
use nodaw_dsp::sampler::sfizz::SfizzInstrument;
use nodaw_dsp::sampler::sfz_refs::scan_sfz_references;
use nodaw_dsp::sampler::SamplerMode;
use nodaw_dsp::soundfont::{soundfont_plan, SoundFontFactory};
use nodaw_dsp::traits::{Instrument, InstrumentFactory};
use serde_json::{json, Value};

const MAX_LIBRARY_DEPTH: usize = 6;

struct Target {
    id: String,
    pack_root: PathBuf,
    sfz: Option<PathBuf>,
    soundfont: Option<(String, u16, u8)>,
    drums: bool,
    installed: bool,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let json = args.iter().any(|arg| arg == "--json");
    let positional: Vec<&String> = args.iter().filter(|arg| !arg.starts_with("--")).collect();
    let folder = PathBuf::from(
        positional
            .first()
            .ok_or("Pass a content root, pack folder or library folder")?,
    );
    let only = positional.get(1).map(|id| id.as_str());
    let targets = targets(&folder, only)?;

    if targets.is_empty() {
        return Err("No SFZ instruments or packs found".into());
    }

    let mut rows = Vec::new();

    for target in &targets {
        eprintln!("[pack-report] {}", target.id);
        rows.push(report(target));
    }

    if json {
        println!("{}", serde_json::to_string_pretty(&rows)?);
    } else {
        print_table(&rows);
    }

    let failed = rows.iter().filter(|row| row.get("error").is_some()).count();

    if failed > 0 {
        return Err(format!("{failed} instrument(s) failed to load").into());
    }

    Ok(())
}

fn targets(folder: &Path, only: Option<&str>) -> Result<Vec<Target>, Box<dyn std::error::Error>> {
    if folder.join("pack.json").is_file() {
        return pack_targets(folder);
    }

    let mut packs: Vec<PathBuf> = std::fs::read_dir(folder)?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.join("pack.json").is_file()
                && !path
                    .file_name()
                    .is_some_and(|name| name.to_string_lossy().starts_with('.'))
        })
        .collect();

    packs.sort();

    if packs.is_empty() {
        return Ok(library_targets(folder));
    }

    let mut targets = Vec::new();

    for pack in packs {
        if only.is_none_or(|id| pack.file_name().is_some_and(|name| name == id)) {
            targets.extend(pack_targets(&pack)?);
        }
    }

    Ok(targets)
}

fn pack_targets(pack: &Path) -> Result<Vec<Target>, Box<dyn std::error::Error>> {
    let manifest: Value = serde_json::from_slice(&std::fs::read(pack.join("pack.json"))?)?;
    let pack_id = manifest["id"].as_str().ok_or("missing pack id")?;
    let mut targets = Vec::new();

    for instrument in manifest["instruments"]
        .as_array()
        .ok_or("missing instruments")?
    {
        let path = instrument["path"].as_str().ok_or("missing path")?;
        let tags = instrument["tags"].as_array().cloned().unwrap_or_default();
        let soundfont = match (instrument["bank"].as_u64(), instrument["program"].as_u64()) {
            (Some(bank), Some(program)) => {
                Some((format!("{pack_id}/{path}"), bank as u16, program as u8))
            }
            _ => None,
        };

        targets.push(Target {
            id: instrument["id"].as_str().ok_or("missing id")?.to_owned(),
            pack_root: pack.to_path_buf(),
            sfz: soundfont.is_none().then(|| pack.join(path)),
            drums: tags
                .iter()
                .any(|tag| tag == "kit" || tag == "gm-percussion")
                || instrument["bank"].as_u64() == Some(128),
            soundfont,
            installed: true,
        });

        for (name, articulation) in instrument["articulations"]
            .as_object()
            .into_iter()
            .flatten()
        {
            let Some(layer) = articulation["path"].as_str().filter(|layer| *layer != path) else {
                continue;
            };

            targets.push(Target {
                id: format!("{}@{name}", instrument["id"].as_str().unwrap_or_default()),
                pack_root: pack.to_path_buf(),
                sfz: Some(pack.join(layer)),
                drums: false,
                soundfont: None,
                installed: true,
            });
        }
    }

    Ok(targets)
}

fn library_targets(folder: &Path) -> Vec<Target> {
    let mut found = Vec::new();
    let mut pending = vec![(folder.to_path_buf(), 0usize)];

    while let Some((directory, depth)) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&directory) else {
            continue;
        };

        for entry in entries.filter_map(Result::ok) {
            let path = entry.path();

            if path.is_dir() && depth < MAX_LIBRARY_DEPTH {
                pending.push((path, depth + 1));
            } else if path
                .extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("sfz"))
            {
                found.push(path);
            }
        }
    }

    found.sort();
    found
        .into_iter()
        .map(|sfz| {
            let id = sfz
                .strip_prefix(folder)
                .unwrap_or(&sfz)
                .to_string_lossy()
                .into_owned();
            let lower = id.to_ascii_lowercase();

            Target {
                drums: ["drum", "kit", "perc"]
                    .iter()
                    .any(|word| lower.contains(word)),
                id,
                pack_root: folder.to_path_buf(),
                sfz: Some(sfz),
                soundfont: None,
                installed: false,
            }
        })
        .collect()
}

fn report(target: &Target) -> Value {
    let started = Instant::now();
    let opened = open(target);
    let load_ms = started.elapsed().as_secs_f64() * 1_000.0;
    let mut row = json!({ "id": target.id, "loadMs": (load_ms * 10.0).round() / 10.0 });

    let (mut voice, details) = match opened {
        Ok(opened) => opened,
        Err(error) => {
            row["error"] = json!(error);

            return row;
        }
    };

    if let Some(details) = details {
        for (key, value) in details {
            row[key] = value;
        }
    }

    if let Some(sfz) = &target.sfz {
        row["missingSamples"] = json!(missing_samples(&target.pack_root, sfz));
        row["velocityLayers"] = json!(layers::velocity_layers(sfz)
            .into_iter()
            .map(|(key, ranges)| (
                key.to_string(),
                ranges
                    .into_iter()
                    .map(|(low, high)| format!("{low}-{high}"))
                    .collect::<Vec<_>>()
            ))
            .collect::<std::collections::BTreeMap<_, _>>());
    }

    match measure(voice.as_mut(), target.drums) {
        Ok((peak, probes)) => {
            let gain_db = (-20.0 * peak.log10()).clamp(-24.0, 36.0);

            row["gainDb"] = json!((gain_db * 10.0).round() / 10.0);
            row["rawPeak"] = json!(peak);
            row["probes"] = json!(probes);
        }
        Err(error) => row["error"] = json!(error),
    }

    row
}

type Opened = (Box<dyn Instrument>, Option<Vec<(&'static str, Value)>>);

fn open(target: &Target) -> Result<Opened, String> {
    if let Some((path, bank, program)) = &target.soundfont {
        let root = target
            .pack_root
            .parent()
            .unwrap_or(&target.pack_root)
            .to_path_buf();
        let voice = SoundFontFactory::new(Some(root)).create(
            &soundfont_plan(path.clone(), *bank, *program, PROBE_GAIN_DB),
            48_000.0,
        )?;

        return Ok((voice, None));
    }

    let sfz = target
        .sfz
        .as_ref()
        .ok_or("instrument has neither an SFZ nor a SoundFont preset")?;
    let voice = if target.installed {
        let root = target.pack_root.parent().unwrap_or(&target.pack_root);

        SfizzInstrument::load_with_mode(sfz, root, 48_000.0, SamplerMode::Export, PROBE_GAIN_DB)?
    } else {
        SfizzInstrument::open_local(sfz, SamplerMode::Export, PROBE_GAIN_DB)?
    };
    let details = vec![
        ("regions", json!(voice.region_count())),
        ("unknownOpcodes", json!(voice.unknown_opcodes())),
        ("preloadedSamples", json!(voice.preloaded_samples())),
        (
            "preloadMiB",
            json!(((voice.buffer_bytes() as f64 / 1_048_576.0) * 10.0).round() / 10.0),
        ),
    ];

    Ok((Box::new(voice), Some(details)))
}

fn missing_samples(root: &Path, sfz: &Path) -> Vec<String> {
    match scan_sfz_references(root, sfz) {
        Ok(references) => references
            .samples
            .into_iter()
            .filter(|sample| !root.join(sample).is_file())
            .collect(),
        Err(error) => vec![format!("unscannable: {error}")],
    }
}

fn measure(voice: &mut dyn Instrument, drums: bool) -> Result<(f32, Vec<Value>), String> {
    let pitches: &[u8] = if drums {
        &DRUM_PITCHES
    } else {
        &MELODIC_PITCHES
    };
    let level = ReferenceLevel::measure(voice, pitches)?;
    let probes = level
        .probes
        .iter()
        .map(|probe| json!({ "midi": probe.midi, "peak": probe.peak, "rms": probe.rms }))
        .collect();

    Ok((level.peak, probes))
}

fn layer_summary(row: &Value) -> String {
    let Some(keys) = row.get("velocityLayers").and_then(Value::as_object) else {
        return "–".into();
    };
    let counts: Vec<(String, usize)> = keys
        .iter()
        .map(|(key, ranges)| (key.clone(), ranges.as_array().map_or(0, Vec::len)))
        .collect();

    if counts.is_empty() {
        return "–".into();
    }

    if counts.len() <= 24 {
        return counts
            .iter()
            .map(|(key, count)| format!("{key}:{count}"))
            .collect::<Vec<_>>()
            .join(" ");
    }

    let min = counts.iter().map(|(_, count)| *count).min().unwrap_or(0);
    let max = counts.iter().map(|(_, count)| *count).max().unwrap_or(0);

    format!("{min}–{max} per key")
}

fn print_table(rows: &[Value]) {
    println!("| instrument | regions | unsupported opcodes | missing samples | velocity layers | preload MiB | peak dBFS | gainDb | load ms |");
    println!("|---|---|---|---|---|---|---|---|---|");

    for row in rows {
        let cell = |key: &str| {
            row.get(key)
                .map(|value| value.to_string())
                .unwrap_or_else(|| "–".into())
        };
        let list = |key: &str| {
            row.get(key)
                .and_then(Value::as_array)
                .map(|items| {
                    if items.is_empty() {
                        "none".into()
                    } else {
                        items
                            .iter()
                            .filter_map(Value::as_str)
                            .collect::<Vec<_>>()
                            .join(", ")
                    }
                })
                .unwrap_or_else(|| "–".into())
        };
        let peak = row
            .get("rawPeak")
            .and_then(Value::as_f64)
            .map(|peak| format!("{:.1}", 20.0 * peak.log10()))
            .unwrap_or_else(|| "–".into());
        let error = row
            .get("error")
            .and_then(Value::as_str)
            .map(|error| format!(" **error: {error}**"))
            .unwrap_or_default();

        println!(
            "| {}{error} | {} | {} | {} | {} | {} | {peak} | {} | {} |",
            row["id"].as_str().unwrap_or("?"),
            cell("regions"),
            list("unknownOpcodes"),
            list("missingSamples"),
            layer_summary(row),
            cell("preloadMiB"),
            row.get("gainDb")
                .and_then(Value::as_f64)
                .map(|gain| format!("{gain:.1}"))
                .unwrap_or_else(|| "–".into()),
            cell("loadMs"),
        );
    }
}
