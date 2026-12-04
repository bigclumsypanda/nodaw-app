// Untrusted JSON (project file, cache): a tiny hand-made one must not force huge allocations or index past a buffer.

use super::analysis::{NoteEvent, SongAnalysis, TimeSpan, VocalBeat, PIPELINE_VERSION};

const MAX_DURATION: f64 = 20.0 * 60.0 + 1.0;
const MAX_BEATS: usize = 20_000;
const MAX_BARS: usize = 5_000;
const MAX_EVENTS: usize = 100_000;
const MAX_SPANS: usize = 10_000;
const MAX_LYRIC_SEGMENTS: usize = 5_000;
const MAX_CLEAN_REGIONS: usize = 512;
const MAX_MODELS: usize = 16;
const MAX_LABEL: usize = 128;
const MAX_LYRIC: usize = 2_000;
const DRUM_LANES: [&str; 8] = ["k", "s", "h", "o", "c", "r", "t1", "t3"];
const SEPARATIONS: [&str; 3] = ["demucs", "partly-clean", "clean"];
const MODES: [&str; 2] = ["major", "minor"];
const TIME_SLACK: f64 = 1.0;

impl SongAnalysis {
    pub fn validate(&self, sha256: &str) -> Result<(), String> {
        if self.sha256 != sha256 || !is_hash(&self.sha256) {
            return Err("the analysis belongs to another file".into());
        }

        if self.version != PIPELINE_VERSION {
            return Err(format!(
                "the analysis is of pipeline {} (this app makes {PIPELINE_VERSION})",
                self.version
            ));
        }

        let duration = self.duration_seconds;

        ensure(
            duration.is_finite() && duration > 0.0 && duration <= MAX_DURATION,
            "duration",
        )?;
        ensure((8_000..=192_000).contains(&self.sample_rate), "sample rate")?;
        ensure(
            self.models.len() <= MAX_MODELS
                && self
                    .models
                    .iter()
                    .all(|model| short(&model.id) && short(&model.version)),
            "models",
        )?;
        self.validate_grid()?;
        ensure(
            self.key.tonic < 12
                && MODES.contains(&self.key.mode.as_str())
                && short(&self.key.tonic_name)
                && unit(self.key.confidence),
            "key",
        )?;
        ensure(
            self.chords.len() <= MAX_EVENTS
                && self.chords.iter().all(|chord| {
                    span(chord.start, chord.end, duration)
                        && chord.root.is_none_or(|root| root < 12)
                        && chord.bass.is_none_or(|bass| bass < 12)
                        && short(&chord.label)
                        && short(&chord.quality)
                        && unit(chord.confidence)
                }),
            "chords",
        )?;
        ensure(
            [&self.notes.bass, &self.notes.vocals, &self.notes.other]
                .iter()
                .all(|notes| {
                    notes.len() <= MAX_EVENTS && notes.iter().all(|note| valid_note(note, duration))
                }),
            "notes",
        )?;
        ensure(
            self.drums.len() <= MAX_EVENTS
                && self.drums.iter().all(|hit| {
                    time(hit.time, duration)
                        && DRUM_LANES.contains(&hit.lane.as_str())
                        && hit.velocity <= 127
                }),
            "drums",
        )?;
        ensure(spans(&self.vocal_activity, duration), "vocal activity")?;
        ensure(
            self.vocal_contour.len() <= MAX_BEATS
                && self
                    .vocal_contour
                    .iter()
                    .all(|beat| valid_vocal_beat(beat, duration))
                && self
                    .vocal_contour
                    .windows(2)
                    .all(|pair| pair[0].start <= pair[1].start),
            "vocal contour",
        )?;
        ensure(
            self.lyrics.language.as_deref().is_none_or(short)
                && self.lyrics.note.as_deref().is_none_or(short)
                && self.lyrics.segments.len() <= MAX_LYRIC_SEGMENTS
                && self.lyrics.segments.iter().all(|segment| {
                    span(segment.start, segment.end, duration)
                        && segment.text.chars().count() <= MAX_LYRIC
                        && unit(segment.confidence)
                }),
            "lyrics",
        )?;
        ensure(
            self.bars.len() <= MAX_BARS
                && self.bars.iter().all(|bar| {
                    span(bar.start, bar.end, duration)
                        && bar.chroma.len() == 12
                        && bar.timbre.len() == 20
                        && bar
                            .chroma
                            .iter()
                            .chain(&bar.timbre)
                            .all(|value| value.is_finite())
                        && short(&bar.chord)
                        && bar.loudness.is_finite()
                        && bar.vocal_loudness.is_finite()
                        && unit(bar.vocals)
                        && bar.onset_density.is_finite()
                        && bar.onset_density >= 0.0
                }),
            "bars",
        )?;
        ensure(
            [
                &self.stems.drums,
                &self.stems.bass,
                &self.stems.other,
                &self.stems.vocals,
            ]
            .iter()
            .all(|stem| stem.is_empty() || is_hash(stem)),
            "stems",
        )?;
        ensure(
            self.stems.vocals_clean.len() <= MAX_CLEAN_REGIONS
                && self.stems.vocals_clean.iter().all(|region| {
                    span(region.start, region.end, duration)
                        && region.end > region.start
                        && is_hash(&region.sha256)
                        && short(&region.model)
                }),
            "clean vocal regions",
        )?;
        ensure(
            SEPARATIONS.contains(&self.vocal_separation.as_str()),
            "vocal separation",
        )
    }

    fn validate_grid(&self) -> Result<(), String> {
        let grid = &self.grid;
        let duration = self.duration_seconds;

        ensure(
            (2..=12).contains(&grid.beats_per_bar) && matches!(grid.beat_unit, 4 | 8),
            "meter",
        )?;
        ensure(
            grid.tempo.is_finite() && (20.0..=400.0).contains(&grid.tempo),
            "tempo",
        )?;
        ensure(
            grid.beats.len() <= MAX_BEATS && sorted_times(&grid.beats, duration),
            "beats",
        )?;
        ensure(
            grid.downbeats.len() <= MAX_BEATS && sorted_times(&grid.downbeats, duration),
            "downbeats",
        )?;
        ensure(
            grid.tempo_curve.len() <= MAX_BARS
                && grid
                    .tempo_curve
                    .iter()
                    .all(|tempo| tempo.is_finite() && *tempo > 0.0 && *tempo <= 2_000.0),
            "tempo curve",
        )?;
        ensure(time(grid.first_downbeat, duration), "first downbeat")
    }
}

fn ensure(ok: bool, what: &str) -> Result<(), String> {
    if ok {
        Ok(())
    } else {
        Err(format!("the analysis has invalid {what}"))
    }
}

fn is_hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn short(value: &str) -> bool {
    value.chars().count() <= MAX_LABEL
}

fn unit(value: f32) -> bool {
    value.is_finite() && (0.0..=1.0).contains(&value)
}

fn time(value: f64, duration: f64) -> bool {
    value.is_finite() && (0.0..=duration + TIME_SLACK).contains(&value)
}

fn span(start: f64, end: f64, duration: f64) -> bool {
    time(start, duration) && time(end, duration) && start <= end
}

fn sorted_times(times: &[f64], duration: f64) -> bool {
    times.iter().all(|value| time(*value, duration))
        && times.windows(2).all(|pair| pair[0] <= pair[1])
}

fn spans(spans: &[TimeSpan], duration: f64) -> bool {
    spans.len() <= MAX_SPANS
        && spans
            .iter()
            .all(|entry| span(entry.start, entry.end, duration))
        && spans.windows(2).all(|pair| pair[0].end <= pair[1].start)
}

fn valid_vocal_beat(beat: &VocalBeat, duration: f64) -> bool {
    span(beat.start, beat.end, duration)
        && beat.pitch.is_finite()
        && (0.0..=127.0).contains(&beat.pitch)
        && unit(beat.voiced)
        && unit(beat.confidence)
}

fn valid_note(note: &NoteEvent, duration: f64) -> bool {
    span(note.start, note.end, duration)
        && note.pitch <= 127
        && note.velocity <= 127
        && unit(note.confidence)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> SongAnalysis {
        serde_json::from_str(include_str!(
            "../../../../tests/Support/Takes/Fixtures/synthwave.analysis.json"
        ))
        .expect("fixture")
    }

    #[test]
    fn a_real_analysis_passes_and_belongs_to_its_file_only() {
        let analysis = fixture();
        let sha256 = analysis.sha256.clone();

        assert_eq!(analysis.validate(&sha256), Ok(()));
        assert!(analysis.validate(&"0".repeat(64)).is_err());
    }

    #[test]
    fn out_of_range_facts_are_refused() {
        let sha256 = fixture().sha256;
        let broken: [fn(&mut SongAnalysis); 8] = [
            |analysis| analysis.grid.beats_per_bar = u32::MAX,
            |analysis| analysis.version += 1,
            |analysis| analysis.grid.beats.reverse(),
            |analysis| analysis.key.tonic = 12,
            |analysis| {
                analysis.notes.bass.push(NoteEvent {
                    start: 5.0,
                    end: 1.0,
                    pitch: 40,
                    velocity: 90,
                    confidence: 0.5,
                })
            },
            |analysis| analysis.bars[0].chroma.pop().map_or((), |_| ()),
            |analysis| analysis.duration_seconds = f64::NAN,
            |analysis| {
                analysis.drums.push(super::super::analysis::DrumHit {
                    time: 1.0,
                    lane: "x".into(),
                    velocity: 10,
                })
            },
        ];

        for (index, change) in broken.iter().enumerate() {
            let mut analysis = fixture();

            change(&mut analysis);
            assert!(analysis.validate(&sha256).is_err(), "case {index} passed");
        }
    }
}
