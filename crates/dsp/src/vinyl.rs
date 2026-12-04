use std::sync::Arc;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::varispeed::{VarispeedSource, MAX_SPEED};
use crate::sampler::wav::SampleData;
use crate::traits::{Instrument, InstrumentFactory, SplitEvent, SplitEventKind};

pub const VINYL: &str = "vinyl";
pub const MAX_SOURCES: usize = 16;
pub const MAX_POINTS: usize = 32_768;
pub const MAX_FADER: f32 = 4.0;
const TAIL_FRAMES: u64 = 480;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct VinylParams {
    pub sources: Vec<VinylSource>,
    pub cues: Vec<VinylCue>,
    pub motion: Vec<VinylPoint>,
    pub fader: Vec<VinylPoint>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(untagged)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum VinylSource {
    File(String),
    Rendered(VinylRender),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct VinylRender {
    pub instrument: crate::plan::InstrumentPlan,
    pub pitches: Vec<u8>,
    pub velocity: u8,
    pub held_frames: u32,
    pub frames: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct VinylCue {
    #[ts(type = "number")]
    pub frame: u64,
    pub source: u16,
    pub position: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct VinylPoint {
    #[ts(type = "number")]
    pub frame: u64,
    pub value: f32,
}

impl VinylParams {
    pub fn parse(value: &serde_json::Value) -> Result<Self, String> {
        let params: Self = serde_json::from_value(value.clone())
            .map_err(|error| format!("vinyl params: {error}"))?;

        if params.sources.len() > MAX_SOURCES {
            return Err(format!(
                "a scratch deck holds at most {MAX_SOURCES} recordings"
            ));
        }

        for source in &params.sources {
            if let VinylSource::Rendered(render) = source {
                render.check()?;
            }
        }

        if [params.cues.len(), params.motion.len(), params.fader.len()]
            .iter()
            .any(|count| *count > MAX_POINTS)
        {
            return Err(format!(
                "a scratch deck plays at most {MAX_POINTS} points per curve"
            ));
        }

        if !params
            .cues
            .windows(2)
            .all(|pair| pair[0].frame <= pair[1].frame)
            || !params
                .motion
                .windows(2)
                .all(|pair| pair[0].frame <= pair[1].frame)
            || !params
                .fader
                .windows(2)
                .all(|pair| pair[0].frame <= pair[1].frame)
        {
            return Err("scratch cues and curves must be in timeline order".into());
        }

        if params
            .cues
            .iter()
            .any(|cue| usize::from(cue.source) >= params.sources.len() || !cue.position.is_finite())
        {
            return Err("a scratch cue names a missing recording or no position".into());
        }

        if params
            .motion
            .iter()
            .any(|point| !point.value.is_finite() || f64::from(point.value.abs()) > MAX_SPEED)
        {
            return Err(format!("scratch speeds lie within ±{MAX_SPEED}"));
        }

        if params
            .fader
            .iter()
            .any(|point| !(0.0..=MAX_FADER).contains(&point.value))
        {
            return Err(format!("the scratch fader moves between 0 and {MAX_FADER}"));
        }

        Ok(params)
    }
}

pub fn source_sample(
    content_root: Option<&std::path::Path>,
    path: &str,
) -> Result<Arc<SampleData>, String> {
    if let Some(data) = crate::sampler::library::PackFileLibrary::sample(path) {
        return Ok(data);
    }

    let Some(root) = content_root else {
        return Err(format!("scratch source `{path}` is not loaded"));
    };
    let file = crate::sampler::pack_files::verified_pack_file(root, path, MAX_SOURCE_BYTES)?;

    crate::sampler::cache::SampleCache::load(&file, 48_000)
}

const MAX_RENDER_FRAMES: u32 = 8 * 48_000;
const MAX_RENDER_PITCHES: usize = 8;
const RENDER_CACHE: usize = 32;

impl VinylRender {
    fn check(&self) -> Result<(), String> {
        if [
            VINYL,
            crate::plugin::CLAP,
            crate::stem::STEM,
            crate::clip::CLIP,
        ]
        .contains(&self.instrument.kind.as_str())
        {
            return Err(format!(
                "a `{}` sound cannot be rendered into a scratch record",
                self.instrument.kind
            ));
        }

        if self.pitches.is_empty()
            || self.pitches.len() > MAX_RENDER_PITCHES
            || self.pitches.iter().any(|pitch| *pitch > 127)
            || self.velocity == 0
            || self.velocity > 127
        {
            return Err(format!("a rendered scratch record plays 1 to {MAX_RENDER_PITCHES} notes at velocity 1..127"));
        }

        if self.frames == 0 || self.frames > MAX_RENDER_FRAMES || self.held_frames > self.frames {
            return Err(
                "a rendered scratch record lasts up to eight seconds and holds its notes within it"
                    .into(),
            );
        }

        Ok(())
    }
}

pub fn render_source(
    render: &VinylRender,
    factory: &dyn InstrumentFactory,
) -> Result<Arc<SampleData>, String> {
    static CACHE: std::sync::Mutex<Vec<(String, Arc<SampleData>)>> =
        std::sync::Mutex::new(Vec::new());

    let key = serde_json::to_string(render).map_err(|error| error.to_string())?;

    if let Some((_, data)) = CACHE
        .lock()
        .map_err(|_| "render cache poisoned".to_string())?
        .iter()
        .find(|(cached, _)| *cached == key)
    {
        return Ok(Arc::clone(data));
    }

    let mut instrument = factory.create(&render.instrument, 48_000.0)?;
    let frames = render.frames as usize;
    let mut data = vec![0.0f32; frames * 2];
    let held = render.held_frames as usize;
    let block = 256;

    for (index, chunk) in data.chunks_mut(block * 2).enumerate() {
        let start = index * block;
        let end = start + chunk.len() / 2;
        let mut events: Vec<SplitEvent> = Vec::new();

        if start == 0 {
            events.extend(
                render
                    .pitches
                    .iter()
                    .enumerate()
                    .map(|(id, &pitch)| SplitEvent {
                        frame: 0,
                        kind: SplitEventKind::NoteOn {
                            id: id as u64 + 1,
                            pitch,
                            velocity: render.velocity,
                            articulation: crate::plan::Articulation::Normal,
                            glide: false,
                        },
                    }),
            );
        }

        if (start..end).contains(&held) {
            events.extend(
                render
                    .pitches
                    .iter()
                    .enumerate()
                    .map(|(id, &pitch)| SplitEvent {
                        frame: held - start,
                        kind: SplitEventKind::NoteOff {
                            id: id as u64 + 1,
                            pitch,
                        },
                    }),
            );
        }

        instrument.render(&events, chunk, 48_000.0);
    }

    let recorded = Arc::new(SampleData {
        channels: 2,
        frames,
        data,
    });
    let mut cache = CACHE
        .lock()
        .map_err(|_| "render cache poisoned".to_string())?;

    if cache.len() >= RENDER_CACHE {
        cache.remove(0);
    }

    cache.push((key, Arc::clone(&recorded)));

    Ok(recorded)
}

const MAX_SOURCE_BYTES: u64 = 48_000 * 60 * 6 + 1024;

struct Segment {
    start: u64,
    source: Option<usize>,
    position: f64,
    speed: f64,
    slope: f64,
}

pub struct VinylInstrument {
    sources: Vec<VarispeedSource>,
    segments: Vec<Segment>,
    fader: Vec<VinylPoint>,
    gain: f32,
    position: u64,
    segment: usize,
    fade: usize,
    end: u64,
    held: bool,
}

impl VinylInstrument {
    pub fn load(
        plan: &crate::plan::InstrumentPlan,
        load: impl Fn(&str) -> Result<Arc<SampleData>, String>,
        factory: &dyn InstrumentFactory,
    ) -> Result<Self, String> {
        let params = VinylParams::parse(&plan.params)?;
        let sources = params
            .sources
            .iter()
            .map(|source| match source {
                VinylSource::File(path) => load(path),
                VinylSource::Rendered(render) => render_source(render, factory),
            })
            .map(|data| data.map(VarispeedSource::new))
            .collect::<Result<Vec<_>, _>>()?;
        let segments = segments(&params);
        let last = [
            params.cues.last().map(|cue| cue.frame),
            params.motion.last().map(|point| point.frame),
            params.fader.last().map(|point| point.frame),
        ]
        .into_iter()
        .flatten()
        .max()
        .unwrap_or(0);

        Ok(Self {
            sources,
            segments,
            fader: params.fader,
            gain: crate::dsp::gain_from_db(plan.gain_db),
            position: 0,
            segment: 0,
            fade: 0,
            end: last.saturating_add(TAIL_FRAMES),
            held: false,
        })
    }

    #[inline]
    fn frame(&mut self) -> (f32, f32) {
        let at = self.position;

        while self.segment + 1 < self.segments.len() && self.segments[self.segment + 1].start <= at
        {
            self.segment += 1;
        }

        while self.fade + 1 < self.fader.len() && self.fader[self.fade + 1].frame <= at {
            self.fade += 1;
        }

        let Some(segment) = self
            .segments
            .get(self.segment)
            .filter(|segment| segment.start <= at)
        else {
            return (0.0, 0.0);
        };
        let Some(source) = segment.source.and_then(|index| self.sources.get(index)) else {
            return (0.0, 0.0);
        };
        let gain = fader_at(&self.fader, self.fade, at);

        if gain <= 0.0 {
            return (0.0, 0.0);
        }

        let elapsed = (at - segment.start) as f64;
        let position =
            segment.position + segment.speed * elapsed + 0.5 * segment.slope * elapsed * elapsed;
        let speed = segment.speed + segment.slope * elapsed;
        let (left, right) = source.read(position, speed);
        let level = gain * (speed.abs().min(1.0) as f32);

        (left * level, right * level)
    }
}

impl Instrument for VinylInstrument {
    fn render(&mut self, _events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        if self.held {
            out.fill(0.0);

            return;
        }

        for frame in out.chunks_exact_mut(2) {
            let (left, right) = self.frame();

            frame[0] = left * self.gain;
            frame[1] = right * self.gain;
            self.position += 1;
        }
    }

    fn reset(&mut self) {
        self.seek(0);
    }

    fn set_held(&mut self, held: bool) {
        self.held = held;
    }

    fn seek(&mut self, frame: u64) {
        self.position = frame;
        self.segment = self
            .segments
            .partition_point(|segment| segment.start <= frame)
            .saturating_sub(1);
        self.fade = self
            .fader
            .partition_point(|point| point.frame <= frame)
            .saturating_sub(1);
    }

    fn is_active(&self) -> bool {
        self.position < self.end
    }
}

#[inline(always)]
fn fader_at(points: &[VinylPoint], index: usize, at: u64) -> f32 {
    let Some(point) = points.get(index).filter(|point| point.frame <= at) else {
        return 0.0;
    };
    let Some(next) = points.get(index + 1) else {
        return point.value;
    };

    if next.frame <= point.frame {
        return next.value;
    }

    let fraction = (at - point.frame) as f32 / (next.frame - point.frame) as f32;

    point.value + (next.value - point.value) * fraction
}

fn speed_after(points: &[VinylPoint], at: u64) -> f64 {
    let index = points.partition_point(|point| point.frame <= at);

    if index == 0 {
        return 0.0;
    }

    interpolate(points, index - 1, at)
}

fn speed_before(points: &[VinylPoint], at: u64) -> f64 {
    let index = points.partition_point(|point| point.frame < at);

    if index == 0 {
        return 0.0;
    }

    interpolate(points, index - 1, at)
}

fn interpolate(points: &[VinylPoint], index: usize, at: u64) -> f64 {
    let point = points[index];
    let Some(next) = points.get(index + 1) else {
        return f64::from(point.value);
    };

    if next.frame <= point.frame {
        return f64::from(next.value);
    }

    let fraction = (at.saturating_sub(point.frame)) as f64 / (next.frame - point.frame) as f64;

    f64::from(point.value) + (f64::from(next.value) - f64::from(point.value)) * fraction.min(1.0)
}

fn segments(params: &VinylParams) -> Vec<Segment> {
    let mut starts: Vec<u64> = params
        .cues
        .iter()
        .map(|cue| cue.frame)
        .chain(params.motion.iter().map(|point| point.frame))
        .collect();

    starts.sort_unstable();
    starts.dedup();

    let mut segments: Vec<Segment> = Vec::with_capacity(starts.len());
    let mut cue = 0;

    for (index, &start) in starts.iter().enumerate() {
        let speed = speed_after(&params.motion, start);
        let slope = match starts.get(index + 1) {
            Some(&end) => (speed_before(&params.motion, end) - speed) / (end - start) as f64,
            None => 0.0,
        };
        let (mut source, mut position) = match segments.last() {
            Some(previous) => {
                let elapsed = (start - previous.start) as f64;

                (
                    previous.source,
                    previous.position
                        + previous.speed * elapsed
                        + 0.5 * previous.slope * elapsed * elapsed,
                )
            }
            None => (None, 0.0),
        };

        while cue < params.cues.len() && params.cues[cue].frame <= start {
            source = Some(usize::from(params.cues[cue].source));
            position = params.cues[cue].position;
            cue += 1;
        }

        segments.push(Segment {
            start,
            source,
            position,
            speed,
            slope,
        });
    }

    segments
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan::InstrumentPlan;

    fn ramp(frames: usize) -> Arc<SampleData> {
        let data = (0..frames)
            .map(|frame| frame as f32 / frames as f32)
            .collect();

        Arc::new(SampleData {
            channels: 1,
            frames,
            data,
        })
    }

    fn deck(params: serde_json::Value, data: Arc<SampleData>) -> VinylInstrument {
        let plan = InstrumentPlan {
            kind: VINYL.into(),
            gain_db: 0.0,
            params,
        };

        VinylInstrument::load(
            &plan,
            |_| Ok(Arc::clone(&data)),
            &crate::instruments::TestInstrumentFactory,
        )
        .unwrap()
    }

    fn render(deck: &mut VinylInstrument, frames: usize, block: usize) -> Vec<f32> {
        let mut out = vec![0.0; frames * 2];

        for chunk in out.chunks_mut(block * 2) {
            deck.render(&[], chunk, 48_000.0);
        }

        out
    }

    fn sine(frames: usize) -> Arc<SampleData> {
        let data = (0..frames)
            .map(|frame| libm::sinf(frame as f32 * 0.05) * 0.8)
            .collect();

        Arc::new(SampleData {
            channels: 1,
            frames,
            data,
        })
    }

    fn constant(speed: f32, position: f64) -> serde_json::Value {
        serde_json::json!({
            "sources": ["a.wav"],
            "cues": [{ "frame": 0, "source": 0, "position": position }],
            "motion": [{ "frame": 0, "value": speed }],
            "fader": [{ "frame": 0, "value": 1.0 }],
        })
    }

    #[test]
    fn normal_speed_reproduces_the_sample_and_reverse_speed_plays_it_backwards() {
        let source = sine(4_800);
        let forward = render(
            &mut deck(constant(1.0, 0.0), Arc::clone(&source)),
            4_800,
            256,
        );
        let backward = render(
            &mut deck(constant(-1.0, 4_799.0), Arc::clone(&source)),
            4_800,
            256,
        );

        for frame in 0..4_800 {
            assert_eq!(forward[frame * 2], source.data[frame]);
            assert_eq!(forward[frame * 2 + 1], source.data[frame]);
            assert_eq!(backward[frame * 2], source.data[4_799 - frame]);
        }
    }

    #[test]
    fn a_ramp_down_to_a_stop_is_click_free_and_ends_silent() {
        let source = sine(48_000);
        let params = serde_json::json!({
            "sources": ["a.wav"],
            "cues": [{ "frame": 0, "source": 0, "position": 0.0 }],
            "motion": [{ "frame": 0, "value": 1.0 }, { "frame": 24_000, "value": 0.0 }],
            "fader": [{ "frame": 0, "value": 1.0 }],
        });
        let out = render(&mut deck(params, Arc::clone(&source)), 30_000, 512);
        let largest_step = |samples: &[f32]| {
            samples
                .windows(2)
                .map(|pair| (pair[1] - pair[0]).abs())
                .fold(0.0f32, f32::max)
        };
        let left: Vec<f32> = out.iter().step_by(2).copied().collect();

        assert!(largest_step(&left) <= largest_step(&source.data[..24_000]) + 1.0e-4);
        assert!(left[24_000..].iter().all(|sample| *sample == 0.0));
    }

    #[test]
    fn a_sound_is_rendered_into_a_record_once_and_its_notes_released_inside_it() {
        let render = VinylRender {
            instrument: crate::instruments::test_instrument_plan(
                crate::instruments::TEST_SINE,
                0.0,
                crate::instruments::EnvelopeParams {
                    attack_s: 0.001,
                    decay_s: 0.05,
                    sustain: 0.8,
                    release_s: 0.05,
                },
                crate::instruments::FilterParams {
                    kind: crate::instruments::FilterKind::Lowpass,
                    cutoff_hz: 8_000.0,
                    resonance: 0.7,
                },
            ),
            pitches: vec![60, 64, 67],
            velocity: 100,
            held_frames: 12_000,
            frames: 24_000,
        };
        let first = render_source(&render, &crate::instruments::TestInstrumentFactory).unwrap();
        let again = render_source(&render, &crate::instruments::TestInstrumentFactory).unwrap();
        let level = |range: std::ops::Range<usize>| {
            first.data[range]
                .iter()
                .map(|sample| sample.abs())
                .fold(0.0f32, f32::max)
        };

        assert!(Arc::ptr_eq(&first, &again));
        assert_eq!((first.channels, first.frames), (2, 24_000));
        assert!(level(2_000..20_000) > 0.05);
        assert!(
            level(2 * 20_000..2 * 24_000) < 1.0e-3,
            "the release ends inside the record"
        );

        let mut nested = render.clone();

        nested.instrument.kind = VINYL.into();
        assert!(nested.check().is_err());
    }

    #[test]
    fn a_deck_without_recordings_is_silent_and_a_plan_with_long_curves_validates() {
        let silent = serde_json::json!({ "sources": [], "cues": [], "motion": [], "fader": [] });

        assert!(render(&mut deck(silent, ramp(10)), 256, 64)
            .iter()
            .all(|sample| *sample == 0.0));

        let points = |count: usize| {
            (0..count)
                .map(|frame| serde_json::json!({ "frame": frame, "value": 0.5 }))
                .collect::<Vec<_>>()
        };
        let plan = |count: usize| {
            let mut plan = crate::testing::fixture_plan();

            plan.tracks[0].instrument = InstrumentPlan {
                kind: VINYL.into(),
                gain_db: 0.0,
                params: serde_json::json!({ "sources": ["a.wav"], "cues": [], "motion": points(count), "fader": points(count) }),
            };

            plan
        };

        assert!(crate::plan::validate::validate_plan(&plan(5_000)).is_ok());
        assert!(crate::plan::validate::validate_plan(&plan(MAX_POINTS + 1))
            .unwrap_err()
            .to_string()
            .contains("points per curve"));
    }

    #[test]
    fn the_needle_position_follows_the_speed_curve() {
        let params = serde_json::json!({
            "sources": ["a.wav"],
            "cues": [{ "frame": 100, "source": 0, "position": 1000.0 }],
            "motion": [{ "frame": 100, "value": 0.0 }, { "frame": 300, "value": 2.0 }],
            "fader": [{ "frame": 0, "value": 1.0 }],
        });
        let deck = deck(params, ramp(4_000));

        let last = deck.segments.last().unwrap();

        assert_eq!(last.start, 300);
        assert!((last.position - 1_200.0).abs() < 1.0e-9);
        assert_eq!(last.speed, 2.0);
    }

    #[test]
    fn any_block_split_and_a_seek_give_the_same_stream() {
        let params = serde_json::json!({
            "sources": ["a.wav"],
            "cues": [{ "frame": 0, "source": 0, "position": 2000.0 }, { "frame": 3000, "source": 0, "position": 500.0 }],
            "motion": [{ "frame": 0, "value": 1.0 }, { "frame": 1500, "value": -3.0 }, { "frame": 3000, "value": 0.5 }, { "frame": 6000, "value": 0.5 }],
            "fader": [{ "frame": 0, "value": 1.0 }, { "frame": 2000, "value": 1.0 }, { "frame": 2010, "value": 0.0 }, { "frame": 3000, "value": 1.0 }],
        });
        let source = ramp(8_000);
        let whole = render(&mut deck(params.clone(), Arc::clone(&source)), 6_000, 6_000);

        for block in [1, 64, 333] {
            assert_eq!(
                render(&mut deck(params.clone(), Arc::clone(&source)), 6_000, block),
                whole
            );
        }

        let mut sought = deck(params, source);

        sought.seek(2_500);

        assert_eq!(render(&mut sought, 3_500, 128), whole[5_000..]);
    }
}
