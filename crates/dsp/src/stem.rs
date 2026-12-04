use std::sync::Arc;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::sampler::wav::SampleData;
use crate::traits::{Instrument, InstrumentFactory, SplitEvent};

pub const STEM: &str = "stem";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct StemParams {
    pub path: String,
}

pub struct StemFactory;

impl InstrumentFactory for StemFactory {
    fn create(
        &self,
        plan: &crate::plan::InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: StemParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("stem params: {error}"))?;
        let data = crate::sampler::library::PackFileLibrary::sample(&params.path)
            .ok_or_else(|| format!("stem `{}` is not registered", params.path))?;

        Ok(Box::new(StemInstrument::new(data, plan.gain_db)))
    }
}

pub struct StemInstrument {
    data: Arc<SampleData>,
    gain: f32,
    position: usize,
    held: bool,
}

impl StemInstrument {
    pub fn new(data: Arc<SampleData>, gain_db: f32) -> Self {
        Self {
            data,
            gain: crate::dsp::gain_from_db(gain_db),
            position: 0,
            held: false,
        }
    }
}

impl Instrument for StemInstrument {
    fn render(&mut self, _events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        if self.held {
            out.fill(0.0);

            return;
        }

        let channels = usize::from(self.data.channels.max(1));

        for frame in out.chunks_exact_mut(2) {
            let (left, right) = if self.position < self.data.frames {
                let base = self.position * channels;
                let left = self.data.data[base];
                let right = self.data.data[base + channels.min(2) - 1];

                (left, right)
            } else {
                (0.0, 0.0)
            };

            frame[0] = left * self.gain;
            frame[1] = right * self.gain;
            self.position += 1;
        }
    }

    fn reset(&mut self) {
        self.position = 0;
    }

    fn set_held(&mut self, held: bool) {
        self.held = held;
    }

    fn seek(&mut self, frame: u64) {
        self.position = frame as usize;
    }

    fn is_active(&self) -> bool {
        self.position < self.data.frames
    }
}
