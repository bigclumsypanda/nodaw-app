use serde::Serialize;
use ts_rs::TS;

use super::{loudness, program, stem};

pub const SECTION_SECONDS: f32 = 20.0;
pub const RELATIVE_FLOOR_DB: f32 = -80.0;
const SEARCH_HOP_SECONDS: f32 = 1.0;

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TonalProfile {
    pub bands_db: Vec<f32>,
    pub integrated_lufs: f32,
    pub crest_db: f32,
    pub loudness_range_lu: Option<f32>,
    pub width: f32,
    pub correlation: Option<f32>,
}

pub fn profile(samples: &[f32], sample_rate: f32) -> Option<TonalProfile> {
    let section = loudest_section(samples, sample_rate);
    let metrics = stem::measure(section, sample_rate);
    let integrated = metrics.integrated_lufs?;
    let image = program::measure(section);

    Some(TonalProfile {
        bands_db: metrics
            .bands_db
            .iter()
            .map(|band| (band - integrated).max(RELATIVE_FLOOR_DB))
            .collect(),
        integrated_lufs: integrated,
        crest_db: metrics.crest_db.unwrap_or(0.0),
        loudness_range_lu: loudness::loudness_range(samples, sample_rate),
        width: metrics.width,
        correlation: image.stereo_correlation,
    })
}

pub fn loudest_section(samples: &[f32], sample_rate: f32) -> &[f32] {
    let frames = samples.len() / 2;
    let section = (SECTION_SECONDS * sample_rate) as usize;

    if frames <= section {
        return samples;
    }

    let hop = (SEARCH_HOP_SECONDS * sample_rate) as usize;
    let hops = frames / hop;
    let energy: Vec<f64> = (0..hops)
        .map(|index| {
            samples[index * hop * 2..(index + 1) * hop * 2]
                .iter()
                .map(|sample| f64::from(*sample) * f64::from(*sample))
                .sum()
        })
        .collect();
    let width = section / hop;
    let mut window: f64 = energy[..width].iter().sum();
    let mut best = (window, 0usize);

    for start in 1..=hops.saturating_sub(width) {
        window += energy[start + width - 1] - energy[start - 1];

        if window > best.0 {
            best = (window, start);
        }
    }

    let from = best.1 * hop * 2;

    &samples[from..from + section * 2]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_profile_is_level_independent_and_finds_the_loud_part() {
        let tone = |amplitude: f32, seconds: f32| -> Vec<f32> {
            (0..(48_000.0 * seconds) as usize)
                .flat_map(|index| {
                    let value = amplitude
                        * libm::sinf(2.0 * core::f32::consts::PI * 500.0 * index as f32 / 48_000.0);

                    [value, value]
                })
                .collect()
        };
        let quiet = profile(&tone(0.05, 30.0), 48_000.0).expect("quiet");
        let loud = profile(&tone(0.5, 30.0), 48_000.0).expect("loud");
        let difference = quiet
            .bands_db
            .iter()
            .zip(&loud.bands_db)
            .map(|(left, right)| (left - right).abs())
            .fold(0.0f32, f32::max);
        let mut song = tone(0.01, 30.0);

        song.extend(tone(0.5, 25.0));

        assert!(
            difference < 0.2,
            "band balance moved {difference} dB with level"
        );
        assert!(
            profile(&song, 48_000.0).expect("song").integrated_lufs > loud.integrated_lufs - 1.0,
            "the loud half is measured"
        );
    }
}
