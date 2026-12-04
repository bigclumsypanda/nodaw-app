use crate::faust::boxed;
use crate::faust_gen::jpverb::{params, FaustJpverb};
use crate::fx::reverb_spaces::JpverbSpace;
use crate::traits::Effect;

const CHUNK: usize = 64;

pub(crate) fn jpverb(space: &JpverbSpace, room: f32, sample_rate: f32) -> Box<dyn Effect> {
    let mut dsp = boxed::<FaustJpverb>();
    let room = room.clamp(0.0, 1.0);

    dsp.init(sample_rate as i32);

    for (param, value) in [
        (
            params::T60,
            space.t60.0 * libm::powf(space.t60.1 / space.t60.0, room),
        ),
        (
            params::SIZE,
            space.size.0 + (space.size.1 - space.size.0) * room,
        ),
        (params::DAMP, space.damp),
        (params::EARLY_DIFF, space.early_diff),
        (params::MOD_DEPTH, space.mod_depth),
        (params::MOD_FREQ, space.mod_freq),
        (params::LOW, space.bands.0),
        (params::MID, space.bands.1),
        (params::HIGH, space.bands.2),
        (params::LOW_CUTOFF, space.crossovers.0),
        (params::HIGH_CUTOFF, space.crossovers.1),
    ] {
        dsp.set_param(param, value);
    }

    Box::new(JpverbEngine { dsp })
}

struct JpverbEngine {
    dsp: Box<FaustJpverb>,
}

impl Effect for JpverbEngine {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        let mut start = 0usize;

        while start < frames {
            let count = CHUNK.min(frames - start);
            let mut inputs = [[0.0f32; CHUNK]; 2];
            let mut outputs = [[0.0f32; CHUNK]; 2];

            for frame in 0..count {
                inputs[0][frame] = input[(start + frame) * 2];
                inputs[1][frame] = input[(start + frame) * 2 + 1];
            }

            self.dsp.compute(count, &inputs, &mut outputs);

            for frame in 0..count {
                output[(start + frame) * 2] = outputs[0][frame];
                output[(start + frame) * 2 + 1] = outputs[1][frame];
            }

            start += count;
        }
    }

    fn reset(&mut self) {
        self.dsp.instance_clear();
    }
}
