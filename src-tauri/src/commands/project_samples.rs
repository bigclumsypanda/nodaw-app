use base64::{engine::general_purpose::STANDARD, Engine as _};
use nodaw_dsp::amp::AmpLibrary;
use nodaw_dsp::fx::CabLibrary;
use nodaw_dsp::sampler::library::PackFileLibrary;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::security::error::CommandError;

const PROJECT_SAMPLE_PATH: &str = "@project/samples/";
const PROJECT_AMP_PATH: &str = "@project/amps/";
const PROJECT_CAB_PATH: &str = "@project/cabs/";
const MAX_SAMPLES: usize = 512;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectSampleEntry {
    pub name: String,
    pub base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RegisterProjectSamplesRequest {
    pub samples: Vec<ProjectSampleEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedProjectSample {
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReleaseProjectSamplesRequest {
    pub names: Vec<String>,
}

#[tauri::command(rename = "engine.release_project_samples")]
pub fn engine_release_project_samples(
    request: ReleaseProjectSamplesRequest,
) -> Result<(), CommandError> {
    if request.names.len() > MAX_SAMPLES {
        return Err(CommandError::service(format!(
            "release at most {MAX_SAMPLES} samples per call"
        )));
    }

    for name in &request.names {
        match gear_kind(name) {
            Some(Gear::Amp) => {
                AmpLibrary::unregister(&format!("{PROJECT_AMP_PATH}{name}"));
            }
            Some(Gear::Cab) => {
                CabLibrary::unregister(&format!("{PROJECT_CAB_PATH}{name}"));
            }
            None if is_generated_name(name) => {
                PackFileLibrary::unregister(&format!("{PROJECT_SAMPLE_PATH}{name}"));
            }
            None => {}
        }
    }

    Ok(())
}

#[tauri::command(rename = "engine.register_project_samples")]
pub async fn engine_register_project_samples(
    request: RegisterProjectSamplesRequest,
) -> Result<Vec<RefusedProjectSample>, CommandError> {
    if request.samples.len() > MAX_SAMPLES {
        return Err(CommandError::service(format!(
            "register at most {MAX_SAMPLES} samples per call"
        )));
    }

    tauri::async_runtime::spawn_blocking(move || register(&request.samples))
        .await
        .map_err(|error| CommandError::service(format!("sample worker failed: {error}")))?
        .map_err(CommandError::service)
}

fn register(samples: &[ProjectSampleEntry]) -> Result<Vec<RefusedProjectSample>, String> {
    let mut refused = Vec::new();

    for sample in samples {
        if let Err(reason) = register_one(sample) {
            refused.push(RefusedProjectSample {
                name: sample.name.clone(),
                reason,
            });
        }
    }

    Ok(refused)
}

fn register_one(sample: &ProjectSampleEntry) -> Result<(), String> {
    let gear = gear_kind(&sample.name);

    if gear.is_none() && !is_generated_name(&sample.name) {
        return Err("not a generated sample, amp capture or cabinet IR name".into());
    }

    let bytes = STANDARD
        .decode(&sample.base64)
        .map_err(|_| "the file is not base64".to_string())?;

    // Content-addressed: the engine caches captures and IRs by path, so a name must never stand for other bytes.
    if gear.is_some() {
        let hash = format!("{:x}", Sha256::digest(&bytes));

        if sample.name.get(4..12) != Some(&hash[..8]) {
            return Err("the file does not match the content hash in its name".into());
        }
    }

    match gear {
        Some(Gear::Amp) => {
            AmpLibrary::register(&format!("{PROJECT_AMP_PATH}{}", sample.name), &bytes).map(|_| ())
        }
        Some(Gear::Cab) => {
            CabLibrary::register(&format!("{PROJECT_CAB_PATH}{}", sample.name), &bytes, true)
                .map(|_| ())
        }
        None => PackFileLibrary::register(&format!("{PROJECT_SAMPLE_PATH}{}", sample.name), &bytes),
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Gear {
    Amp,
    Cab,
}

fn gear_kind(name: &str) -> Option<Gear> {
    let (gear, rest, extension) = if let Some(rest) = name.strip_prefix("amp-") {
        (Gear::Amp, rest, ".nam")
    } else {
        (Gear::Cab, name.strip_prefix("cab-")?, ".wav")
    };
    let rest = rest.strip_suffix(extension)?;
    let (hash, stem) = rest.split_at_checked(8)?;
    let stem = stem.strip_prefix('-')?;
    let valid = hash
        .bytes()
        .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        && (1..=48).contains(&stem.len())
        && stem.as_bytes()[0] != b'-'
        && stem
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');

    valid.then_some(gear)
}

fn is_generated_name(name: &str) -> bool {
    let Some(stem) = name
        .strip_prefix("gen-")
        .and_then(|rest| rest.strip_suffix(".wav"))
    else {
        return false;
    };

    name.len() <= 96
        && !stem.is_empty()
        && stem
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn released_samples_leave_the_library() {
        let name = "gen-release-test-0a1b2c3d.wav";
        let path = format!("{PROJECT_SAMPLE_PATH}{name}");
        let mut cursor = std::io::Cursor::new(Vec::new());
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::new(&mut cursor, spec).unwrap();

        for _ in 0..480 {
            writer.write_sample(8_000i16).unwrap();
        }

        writer.finalize().unwrap();

        let wav = cursor.into_inner();

        register(&[ProjectSampleEntry {
            name: name.into(),
            base64: STANDARD.encode(&wav),
        }])
        .unwrap();
        assert!(PackFileLibrary::is_registered(&path));

        engine_release_project_samples(ReleaseProjectSamplesRequest {
            names: vec![name.into()],
        })
        .unwrap();
        assert!(!PackFileLibrary::is_registered(&path));
    }

    #[test]
    fn accepts_only_generated_wav_names() {
        assert!(is_generated_name("gen-door-1-3fa2c1d0.wav"));
        assert!(!is_generated_name("reference-3fa2c1d0.wav"));
        assert!(!is_generated_name("gen-../x.wav"));
        assert!(!is_generated_name("gen-.wav"));
        assert!(!is_generated_name("gen-door.mp3"));
    }

    #[test]
    fn gear_names_follow_the_score_pattern() {
        assert_eq!(gear_kind("amp-0a1b2c3d-plexi-crunch.nam"), Some(Gear::Amp));
        assert_eq!(gear_kind("cab-0a1b2c3d-v30-sm57.wav"), Some(Gear::Cab));

        for name in [
            "amp-0a1b2c3d-plexi.wav",
            "cab-0a1b2c3d-v30.nam",
            "amp-0A1B2C3D-x.nam",
            "amp-0a1b2c3-x.nam",
            "amp-0a1b2c3d--x.nam",
            "amp-0a1b2c3d-.nam",
            "gen-x.wav",
        ] {
            assert_eq!(gear_kind(name), None, "{name}");
        }
    }

    #[test]
    fn captures_and_irs_register_and_broken_ones_come_back_refused() {
        let capture = br#"{"version":"0.7.0","architecture":"Linear","config":{"receptive_field":1,"bias":false},"weights":[1.0],"sample_rate":48000}"#;
        let mut cursor = std::io::Cursor::new(Vec::new());
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::new(&mut cursor, spec).unwrap();

        for index in 0..480i32 {
            writer.write_sample(((480 - index) * 40) as i16).unwrap();
        }

        writer.finalize().unwrap();
        let ir = cursor.into_inner();
        let entry = |name: &str, bytes: &[u8]| ProjectSampleEntry {
            name: name.into(),
            base64: STANDARD.encode(bytes),
        };
        let named = |kind: &str, stem: &str, bytes: &[u8]| {
            let hash = format!("{:x}", Sha256::digest(bytes));
            let extension = if kind == "amp" { "nam" } else { "wav" };

            format!("{kind}-{}-{stem}.{extension}", &hash[..8])
        };
        let amp = named("amp", "test-amp", capture);
        let cab = named("cab", "test-cab", &ir);
        let broken = named("amp", "broken", b"{}");
        let refused = register(&[
            entry(&amp, capture),
            entry(&cab, &ir),
            entry(&broken, b"{}"),
            entry("amp-0a1b2c3d-renamed.nam", capture),
            entry("amp-0a1b2c3d-ir.wav", &ir),
        ])
        .unwrap();
        let reasons: Vec<(&str, &str)> = refused
            .iter()
            .map(|entry| (entry.name.as_str(), entry.reason.as_str()))
            .collect();

        assert_eq!(reasons.len(), 3, "{reasons:?}");
        assert_eq!(reasons[0].0, broken);
        assert!(reasons[1].1.contains("content hash"));
        assert!(reasons[2].1.contains("not a generated sample"));
        assert!(AmpLibrary::is_registered(&format!("@project/amps/{amp}")));
        assert!(CabLibrary::is_registered(&format!("@project/cabs/{cab}")));

        engine_release_project_samples(ReleaseProjectSamplesRequest {
            names: vec![amp.clone(), cab.clone()],
        })
        .unwrap();
        assert!(!AmpLibrary::is_registered(&format!("@project/amps/{amp}")));
        assert!(!CabLibrary::is_registered(&format!("@project/cabs/{cab}")));
    }
}
