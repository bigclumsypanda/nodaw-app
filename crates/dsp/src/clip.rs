use std::sync::Arc;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::sampler::wav::SampleData;
use crate::traits::{Instrument, InstrumentFactory, SplitEvent};

pub const CLIP: &str = "clip";
pub const MAX_REGIONS: usize = 512;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ClipParams {
    pub regions: Vec<ClipRegion>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ClipRegion {
    pub path: String,
    #[ts(type = "number")]
    pub at_frame: u64,
    #[ts(type = "number")]
    pub length_frames: u64,
    #[ts(type = "number")]
    pub offset_frames: u64,
    pub gain_db: f32,
    pub fade_in_frames: u32,
    pub fade_out_frames: u32,
}

impl ClipParams {
    pub fn parse(value: &serde_json::Value) -> Result<Self, String> {
        let params: Self = serde_json::from_value(value.clone())
            .map_err(|error| format!("clip params: {error}"))?;

        if params.regions.len() > MAX_REGIONS {
            return Err(format!("an audio track plays at most {MAX_REGIONS} clips"));
        }

        if let Some(region) = params
            .regions
            .iter()
            .find(|region| !region.gain_db.is_finite() || region.gain_db.abs() > 48.0)
        {
            return Err(format!("clip `{}` has an invalid gain", region.path));
        }

        if let Some(region) = params.regions.iter().find(|region| {
            region.at_frame.checked_add(region.length_frames).is_none()
                || usize::try_from(region.offset_frames.saturating_add(region.length_frames))
                    .is_err()
        }) {
            return Err(format!("clip `{}` lies beyond the timeline", region.path));
        }

        Ok(params)
    }
}

pub struct ClipFactory;

impl InstrumentFactory for ClipFactory {
    fn create(
        &self,
        plan: &crate::plan::InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        ClipInstrument::load(plan, |path| {
            crate::sampler::library::PackFileLibrary::sample(path)
                .ok_or_else(|| format!("clip `{path}` is not registered"))
        })
        .map(|instrument| Box::new(instrument) as Box<dyn Instrument>)
    }
}

struct Region {
    data: Arc<SampleData>,
    at: u64,
    length: u64,
    offset: u64,
    gain: f32,
    fade_in: u64,
    fade_out: u64,
}

pub struct ClipInstrument {
    regions: Vec<Region>,
    gain: f32,
    position: u64,
    end: u64,
    held: bool,
}

impl ClipInstrument {
    pub fn load(
        plan: &crate::plan::InstrumentPlan,
        load: impl Fn(&str) -> Result<Arc<SampleData>, String>,
    ) -> Result<Self, String> {
        let params = ClipParams::parse(&plan.params)?;
        let mut regions = Vec::with_capacity(params.regions.len());

        for region in &params.regions {
            let data = load(&region.path)?;
            let available = (data.frames as u64).saturating_sub(region.offset_frames);

            regions.push(Region {
                at: region.at_frame,
                length: region.length_frames.min(available),
                offset: region.offset_frames,
                gain: crate::dsp::gain_from_db(region.gain_db),
                fade_in: u64::from(region.fade_in_frames),
                fade_out: u64::from(region.fade_out_frames),
                data,
            });
        }

        let end = regions
            .iter()
            .map(|region| region.at + region.length)
            .max()
            .unwrap_or(0);

        Ok(Self {
            regions,
            gain: crate::dsp::gain_from_db(plan.gain_db),
            position: 0,
            end,
            held: false,
        })
    }
}

impl Region {
    fn envelope(&self, index: u64) -> f32 {
        let fade_in = if index < self.fade_in {
            (index as f32 + 0.5) / self.fade_in as f32
        } else {
            1.0
        };
        let left = self.length - index;
        let fade_out = if left <= self.fade_out {
            (left as f32 - 0.5) / self.fade_out as f32
        } else {
            1.0
        };

        fade_in.min(fade_out)
    }
}

impl Instrument for ClipInstrument {
    fn render(&mut self, _events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        out.fill(0.0);

        if self.held {
            return;
        }

        let frames = (out.len() / 2) as u64;
        let start = self.position;

        self.position += frames;

        for region in &self.regions {
            let from = region.at.max(start);
            let to = (region.at + region.length).min(start + frames);

            if from >= to {
                continue;
            }

            let channels = usize::from(region.data.channels.max(1));
            let right = channels.min(2) - 1;

            for frame in from..to {
                let index = frame - region.at;
                let source = (region.offset + index) as usize * channels;
                let gain = region.gain * self.gain * region.envelope(index);
                let slot = (frame - start) as usize * 2;

                out[slot] += region.data.data[source] * gain;
                out[slot + 1] += region.data.data[source + right] * gain;
            }
        }
    }

    fn reset(&mut self) {
        self.position = 0;
    }

    fn set_held(&mut self, held: bool) {
        self.held = held;
    }

    fn seek(&mut self, frame: u64) {
        self.position = frame;
    }

    fn is_active(&self) -> bool {
        self.position < self.end
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan::InstrumentPlan;

    fn ramp(frames: usize) -> Arc<SampleData> {
        Arc::new(SampleData {
            channels: 2,
            frames,
            data: (0..frames)
                .flat_map(|frame| [frame as f32, -(frame as f32)])
                .collect(),
        })
    }

    fn instrument(regions: serde_json::Value) -> ClipInstrument {
        let plan = InstrumentPlan {
            kind: CLIP.into(),
            gain_db: 0.0,
            params: serde_json::json!({ "regions": regions }),
        };

        ClipInstrument::load(&plan, |_| Ok(ramp(1_000))).expect("clip")
    }

    fn render(clip: &mut ClipInstrument, frames: usize, block: usize) -> Vec<f32> {
        let mut out = vec![0.0; frames * 2];

        for chunk in out.chunks_mut(block * 2) {
            clip.render(&[], chunk, 48_000.0);
        }

        out
    }

    #[test]
    fn plays_each_region_at_its_frame_whatever_the_block_size() {
        let regions = serde_json::json!([
            { "path": "@takes/a.wav", "atFrame": 10, "lengthFrames": 20, "offsetFrames": 100, "gainDb": 0.0, "fadeInFrames": 0, "fadeOutFrames": 0 },
            { "path": "@takes/b.wav", "atFrame": 40, "lengthFrames": 5, "offsetFrames": 0, "gainDb": 0.0, "fadeInFrames": 0, "fadeOutFrames": 0 }
        ]);
        let whole = render(&mut instrument(regions.clone()), 64, 64);
        let pieces = render(&mut instrument(regions), 64, 7);

        assert_eq!(whole, pieces);
        assert_eq!(whole[9 * 2], 0.0);
        assert_eq!(whole[10 * 2], 100.0);
        assert_eq!(whole[29 * 2 + 1], -119.0);
        assert_eq!(whole[30 * 2], 0.0);
        assert_eq!(whole[44 * 2], 4.0);
        assert_eq!(whole[45 * 2], 0.0);
    }

    #[test]
    fn follows_seeks_and_fades_the_region_ends() {
        let regions = serde_json::json!([
            { "path": "@takes/a.wav", "atFrame": 0, "lengthFrames": 100, "offsetFrames": 0, "gainDb": 0.0, "fadeInFrames": 10, "fadeOutFrames": 10 }
        ]);
        let mut clip = instrument(regions);

        clip.seek(95);

        let tail = render(&mut clip, 8, 8);

        assert!(tail[0] < 95.0 && tail[0] > 0.0, "fading out");
        assert_eq!(tail[5 * 2], 0.0, "past the region");
        assert!(!clip.is_active());

        clip.seek(0);
        assert!(clip.is_active());

        let head = render(&mut clip, 12, 12);

        assert_eq!(head[0], 0.0);
        assert!((head[11 * 2] - 11.0).abs() < 1e-4, "after the fade in");
    }

    #[test]
    fn a_region_never_reads_past_its_audio() {
        let regions = serde_json::json!([
            { "path": "@takes/a.wav", "atFrame": 0, "lengthFrames": 5_000, "offsetFrames": 990, "gainDb": 0.0, "fadeInFrames": 0, "fadeOutFrames": 0 }
        ]);
        let out = render(&mut instrument(regions), 20, 20);

        assert_eq!(out[9 * 2], 999.0);
        assert_eq!(out[10 * 2], 0.0);
    }
}
