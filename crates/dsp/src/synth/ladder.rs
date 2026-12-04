use crate::faust::boxed;
use crate::faust_gen::ladder::{params, FaustLadder};

const MAX_FEEDBACK: f32 = 3.9;

pub(crate) struct Ladder {
    dsp: Box<FaustLadder>,
    makeup: f32,
}

impl Ladder {
    pub(crate) fn new(resonance: f32, sample_rate: f32) -> Self {
        let feedback = Ladder::feedback(resonance);
        let mut dsp = boxed::<FaustLadder>();

        dsp.init(sample_rate as i32);
        dsp.set_param(params::K, feedback);

        Self {
            dsp,
            makeup: libm::sqrtf(1.0 + feedback),
        }
    }

    fn feedback(resonance: f32) -> f32 {
        MAX_FEEDBACK * libm::sqrtf(((resonance - 0.5) / 7.5).clamp(0.0, 1.0))
    }

    #[inline(always)]
    pub(crate) fn next(&mut self, left: f32, right: f32, cutoff: f32) -> (f32, f32) {
        let mut out = [[0.0f32; 1]; 2];

        self.dsp.compute(1, &[[left], [right], [cutoff]], &mut out);

        (out[0][0] * self.makeup, out[1][0] * self.makeup)
    }

    pub(crate) fn reset(&mut self) {
        self.dsp.instance_clear();
    }
}
