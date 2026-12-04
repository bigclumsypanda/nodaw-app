use super::analysis::{round2, round3, BarFeatures, DrumHit, NoteEvent, TimeSpan};
use super::beats::slaney_filters;
use super::chords::Chord;
use super::cqt::{self, CqtFrames};
use super::grid::Bar;
use super::key::frame_chroma;
use super::stft::Stft;

const VOCAL_ON_DB: f32 = -14.0;
const VOCAL_OFF_DB: f32 = -20.0;
const VOCAL_FLOOR_DBFS: f32 = -45.0;
const TIMBRE_BANDS: usize = 20;
const TIMBRE_FFT: usize = 2048;

pub fn vocal_activity(
    vocals: &[f32],
    mix: &[f32],
    sample_rate: u32,
    beats: &[f64],
    bar_seconds: f64,
) -> Vec<TimeSpan> {
    let rate = f64::from(sample_rate);
    let mut singing = false;
    let mut spans: Vec<TimeSpan> = Vec::new();

    for pair in beats.windows(2) {
        let (from, to) = ((pair[0] * rate) as usize, (pair[1] * rate) as usize);
        let voice = rms_db(vocals, from, to);
        let ratio = voice - rms_db(mix, from, to);

        singing = voice > VOCAL_FLOOR_DBFS
            && if singing {
                ratio > VOCAL_OFF_DB
            } else {
                ratio > VOCAL_ON_DB
            };

        if !singing {
            continue;
        }

        match spans.last_mut() {
            Some(span) if pair[0] - span.end < bar_seconds => span.end = pair[1],
            _ => spans.push(TimeSpan {
                start: pair[0],
                end: pair[1],
            }),
        }
    }

    spans
        .into_iter()
        .filter(|span| span.end - span.start >= bar_seconds)
        .map(|span| TimeSpan {
            start: round3(span.start),
            end: round3(span.end),
        })
        .collect()
}

fn rms_db(mono: &[f32], from: usize, to: usize) -> f32 {
    let end = to.min(mono.len());
    let start = from.min(end);

    if end == start {
        return -120.0;
    }

    let power = mono[start..end]
        .iter()
        .map(|sample| sample * sample)
        .sum::<f32>()
        / (end - start) as f32;

    10.0 * power.max(1e-12).log10()
}

pub struct BarInputs<'a> {
    pub bars: &'a [Bar],
    pub beats_per_bar: u32,
    pub cqt: &'a CqtFrames,
    pub chords: &'a [Chord],
    pub mix_22k: &'a [f32],
    pub k_weighted_48k: &'a [Vec<f32>; 2],
    pub vocals_k_weighted_48k: &'a [Vec<f32>; 2],
    pub vocals: &'a [TimeSpan],
    pub drums: &'a [DrumHit],
    pub notes: [&'a [NoteEvent]; 3],
}

pub fn bar_features(inputs: &BarInputs) -> Vec<BarFeatures> {
    let timbre = TimbreFrames::new(inputs.mix_22k);
    let cqt_seconds = cqt::HOP as f64 / f64::from(cqt::SAMPLE_RATE);

    inputs
        .bars
        .iter()
        .map(|bar| {
            let frames = frame_range(bar, cqt_seconds, inputs.cqt.frames);
            let mut chroma = [0.0f32; 12];

            for frame in frames.clone() {
                for (sum, value) in chroma.iter_mut().zip(frame_chroma(inputs.cqt.frame(frame))) {
                    *sum += value;
                }
            }

            let total: f32 = chroma.iter().sum();
            let onsets = inputs
                .drums
                .iter()
                .filter(|hit| inside(bar, hit.time))
                .count()
                + inputs
                    .notes
                    .iter()
                    .flat_map(|notes| notes.iter())
                    .filter(|note| inside(bar, note.start))
                    .count();
            let vocal_time: f64 = inputs
                .vocals
                .iter()
                .map(|span| (span.end.min(bar.end) - span.start.max(bar.start)).max(0.0))
                .sum();
            let length = (bar.end - bar.start).max(1e-6);
            let loudness = cutoff_db(dsp_span_lufs(inputs.k_weighted_48k, bar));
            let vocal_loudness = cutoff_db(dsp_span_lufs(inputs.vocals_k_weighted_48k, bar));

            BarFeatures {
                start: round3(bar.start),
                end: round3(bar.end),
                chroma: chroma
                    .iter()
                    .map(|value| round2(if total > 0.0 { value / total } else { 0.0 }))
                    .collect(),
                chord: longest_chord(inputs.chords, bar),
                timbre: timbre.bar(bar).iter().map(|value| round2(*value)).collect(),
                loudness: round2(loudness),
                vocal_loudness: round2(vocal_loudness),
                vocals: round2((vocal_time / length) as f32),
                onset_density: round2(onsets as f32 / inputs.beats_per_bar.max(1) as f32),
            }
        })
        .collect()
}

fn dsp_span_lufs(channels: &[Vec<f32>; 2], bar: &Bar) -> f32 {
    let (from, to) = (
        (bar.start * 48_000.0) as usize,
        (bar.end * 48_000.0) as usize,
    );

    nodaw_dsp::analysis::loudness::span_lufs(channels, from, to)
}

fn cutoff_db(value: f32) -> f32 {
    if value.is_finite() {
        value.max(-70.0)
    } else {
        -70.0
    }
}

fn inside(bar: &Bar, time: f64) -> bool {
    bar.start <= time && time < bar.end
}

fn frame_range(bar: &Bar, seconds: f64, frames: usize) -> std::ops::Range<usize> {
    let from = ((bar.start / seconds).round() as usize).min(frames);
    let to = ((bar.end / seconds).round() as usize).clamp(from, frames);

    from..to
}

fn longest_chord(chords: &[Chord], bar: &Bar) -> String {
    chords
        .iter()
        .map(|chord| (chord, chord.end.min(bar.end) - chord.start.max(bar.start)))
        .filter(|(_, overlap)| *overlap > 0.0)
        .max_by(|left, right| left.1.total_cmp(&right.1))
        .map_or_else(|| "N".to_string(), |(chord, _)| chord.label.clone())
}

struct TimbreFrames {
    seconds: f64,
    frames: Vec<[f32; TIMBRE_BANDS]>,
}

impl TimbreFrames {
    fn new(mono: &[f32]) -> Self {
        let stft = Stft::hann(TIMBRE_FFT, cqt::HOP, false);
        let spectrum = stft.forward(mono);
        let filters = slaney_filters(
            spectrum.bins,
            cqt::SAMPLE_RATE,
            30.0,
            11_000.0,
            TIMBRE_BANDS,
        );
        let frames = (0..spectrum.frames)
            .map(|frame| {
                let bins = spectrum.frame(frame);
                let mut bands = [0.0f32; TIMBRE_BANDS];

                for (band, filter) in bands.iter_mut().zip(&filters) {
                    *band = filter
                        .iter()
                        .map(|(bin, weight)| weight * bins[*bin].norm_sqr())
                        .sum();
                }

                bands
            })
            .collect();

        Self {
            seconds: cqt::HOP as f64 / f64::from(cqt::SAMPLE_RATE),
            frames,
        }
    }

    fn bar(&self, bar: &Bar) -> [f32; TIMBRE_BANDS] {
        let range = frame_range(bar, self.seconds, self.frames.len());
        let count = range.len().max(1) as f32;
        let mut sums = [0.0f32; TIMBRE_BANDS];

        for frame in range {
            for (sum, value) in sums.iter_mut().zip(self.frames[frame]) {
                *sum += value;
            }
        }

        sums.map(|sum| 10.0 * (sum / count).max(1e-10).log10())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_voice_over_a_steady_mix_becomes_one_span() {
        let rate = 1000u32;
        let seconds = 40usize;
        let beats: Vec<f64> = (0..seconds * 2).map(|beat| beat as f64 * 0.5).collect();
        let mut vocals = vec![0.0f32; seconds * rate as usize];
        let mix: Vec<f32> = (0..seconds * rate as usize)
            .map(|n| 0.3 * ((n as f32) * 0.7).sin())
            .collect();

        for (index, sample) in vocals.iter_mut().enumerate().take(24_000).skip(8_000) {
            if !(15_000..15_500).contains(&index) {
                *sample = 0.25 * ((index as f32) * 1.3).sin();
            }
        }

        let spans = vocal_activity(&vocals, &mix, rate, &beats, 2.0);

        assert_eq!(
            spans,
            vec![TimeSpan {
                start: 8.0,
                end: 24.0
            }]
        );
    }
}
