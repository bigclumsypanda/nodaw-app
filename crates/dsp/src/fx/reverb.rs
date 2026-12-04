use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::biquad::Biquad;
use crate::dsp::flush_denormal;
use crate::fx::reverb_spaces::{ReverbSpace, SpaceEngine};
use crate::traits::Effect;

pub const REVERB: &str = "reverb";

const MAX_PREDELAY_FRAMES: u32 = 24_000;
const CHUNK_FRAMES: usize = 256;
const RETURN_FILTER_Q: f32 = 0.707;
const MAX_FILTER_HZ: f32 = 20_000.0;

const FDN_TUNINGS: [usize; 8] = [1423, 1571, 1723, 1877, 2039, 2179, 2333, 2477];
const FDN_INPUT_GAIN: f32 = 0.1;
const FDN_FEEDBACK_MIN: f32 = 0.72;
const FDN_FEEDBACK_RANGE: f32 = 0.26;
const FDN_INPUT_SIGNS: [f32; 8] = [1.0, -1.0, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0];
const FDN_LEFT_TAPS: [f32; 8] = [
    0.353_553_4,
    0.353_553_4,
    -0.353_553_4,
    -0.353_553_4,
    0.353_553_4,
    -0.353_553_4,
    0.353_553_4,
    -0.353_553_4,
];
const FDN_RIGHT_TAPS: [f32; 8] = [
    0.353_553_4,
    -0.353_553_4,
    0.353_553_4,
    -0.353_553_4,
    -0.353_553_4,
    0.353_553_4,
    0.353_553_4,
    -0.353_553_4,
];

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ReverbParams {
    pub space: ReverbSpace,
    pub room: f32,
    pub mix: f32,
    pub predelay_frames: u32,
    pub low_cut_hz: f32,
    pub high_cut_hz: f32,
}

impl Default for ReverbParams {
    fn default() -> Self {
        Self {
            space: ReverbSpace::Hall,
            room: 0.5,
            mix: 0.25,
            predelay_frames: 0,
            low_cut_hz: 180.0,
            high_cut_hz: 12_000.0,
        }
    }
}

pub(crate) struct Comb {
    buffer: Vec<f32>,
    index: usize,
    feedback: f32,
    damp: f32,
    state: f32,
}

impl Comb {
    pub(crate) fn new(length: usize, feedback: f32, damp: f32) -> Self {
        Self {
            buffer: vec![0.0; length.max(1)],
            index: 0,
            feedback,
            damp,
            state: 0.0,
        }
    }

    pub(crate) fn reset(&mut self) {
        self.buffer.fill(0.0);
        self.index = 0;
        self.state = 0.0;
    }

    #[inline(always)]
    pub(crate) fn process(&mut self, input: f32) -> f32 {
        let output = self.buffer[self.index];

        self.state = flush_denormal(output * (1.0 - self.damp) + self.state * self.damp);
        self.buffer[self.index] = input + self.state * self.feedback;
        self.index += 1;

        if self.index >= self.buffer.len() {
            self.index = 0;
        }

        output
    }
}

pub(crate) struct Allpass {
    buffer: Vec<f32>,
    index: usize,
    feedback: f32,
}

impl Allpass {
    pub(crate) fn new(length: usize) -> Self {
        Self {
            buffer: vec![0.0; length.max(1)],
            index: 0,
            feedback: 0.5,
        }
    }

    pub(crate) fn reset(&mut self) {
        self.buffer.fill(0.0);
        self.index = 0;
    }

    #[inline(always)]
    pub(crate) fn process(&mut self, input: f32) -> f32 {
        let buffered = self.buffer[self.index];
        let output = -input + buffered;

        self.buffer[self.index] = flush_denormal(input + buffered * self.feedback);
        self.index += 1;

        if self.index >= self.buffer.len() {
            self.index = 0;
        }

        output
    }
}

pub(crate) struct Predelay {
    left: Vec<f32>,
    right: Vec<f32>,
    index: usize,
}

impl Predelay {
    pub(crate) fn new(frames: u32) -> Self {
        let length = (frames as usize).max(1);

        Self {
            left: vec![0.0; length],
            right: vec![0.0; length],
            index: 0,
        }
    }

    fn active(&self) -> bool {
        self.left.len() > 1
    }

    pub(crate) fn reset(&mut self) {
        self.left.fill(0.0);
        self.right.fill(0.0);
        self.index = 0;
    }

    #[inline(always)]
    pub(crate) fn process(&mut self, left: f32, right: f32) -> (f32, f32) {
        if !self.active() {
            return (left, right);
        }

        let delayed_left = self.left[self.index];
        let delayed_right = self.right[self.index];

        self.left[self.index] = left;
        self.right[self.index] = right;
        self.index += 1;

        if self.index >= self.left.len() {
            self.index = 0;
        }

        (delayed_left, delayed_right)
    }
}

struct FdnCore {
    lines: [Vec<f32>; 8],
    indices: [usize; 8],
    damping_state: [f32; 8],
    feedback: f32,
    damp: f32,
    wet1: f32,
    wet2: f32,
}

impl FdnCore {
    fn new(size: f32, damping: f32, width: f32) -> Self {
        let scale = 0.7 + size * 0.8;
        let mut lines: [Vec<f32>; 8] = std::array::from_fn(|_| Vec::new());

        for (line, tuning) in lines.iter_mut().zip(FDN_TUNINGS) {
            let length = ((tuning as f32) * scale).round().max(1.0) as usize;

            *line = vec![0.0; length];
        }

        let wet1 = width * 0.5 + 0.5;
        let wet2 = (1.0 - width) * 0.5;

        Self {
            lines,
            indices: [0; 8],
            damping_state: [0.0; 8],
            feedback: FDN_FEEDBACK_MIN + size * FDN_FEEDBACK_RANGE,
            damp: damping * 0.5,
            wet1,
            wet2,
        }
    }

    fn reset(&mut self) {
        for line in &mut self.lines {
            line.fill(0.0);
        }

        self.indices = [0; 8];
        self.damping_state = [0.0; 8];
    }

    #[inline(always)]
    fn hadamard(values: &mut [f32; 8]) {
        let mut span = 1usize;

        while span < 8 {
            let mut base = 0usize;

            while base < 8 {
                for index in base..base + span {
                    let a = values[index];
                    let b = values[index + span];

                    values[index] = a + b;
                    values[index + span] = a - b;
                }

                base += span * 2;
            }

            span *= 2;
        }
    }

    #[inline(always)]
    fn process(&mut self, delayed_left: f32, delayed_right: f32) -> (f32, f32) {
        let mut outputs = [0.0f32; 8];
        let mut mixed = [0.0f32; 8];

        for line in 0..8 {
            let output = self.lines[line][self.indices[line]];

            outputs[line] = output;
            self.damping_state[line] =
                flush_denormal(output * (1.0 - self.damp) + self.damping_state[line] * self.damp);
            mixed[line] = self.damping_state[line];
        }

        FdnCore::hadamard(&mut mixed);

        let input = (delayed_left + delayed_right) * FDN_INPUT_GAIN;

        for line in 0..8 {
            let length = self.lines[line].len();
            let write = input * FDN_INPUT_SIGNS[line] + mixed[line] * self.feedback * 0.353_553_4;

            self.lines[line][self.indices[line]] = flush_denormal(write);
            self.indices[line] += 1;

            if self.indices[line] >= length {
                self.indices[line] = 0;
            }
        }

        let mut wet_left = 0.0f32;
        let mut wet_right = 0.0f32;

        for line in 0..8 {
            wet_left += outputs[line] * FDN_LEFT_TAPS[line];
            wet_right += outputs[line] * FDN_RIGHT_TAPS[line];
        }

        (
            wet_left * self.wet1 + wet_right * self.wet2,
            wet_right * self.wet1 + wet_left * self.wet2,
        )
    }
}

enum ReverbCore {
    Fdn(Box<FdnCore>),
    Native(Box<dyn Effect>),
}

pub(crate) struct ReverbEffect {
    predelay: Predelay,
    core: ReverbCore,
    low_cut: [Option<Biquad>; 2],
    high_cut: [Option<Biquad>; 2],
    wet_gain: f32,
    mix: f32,
    target_mix: f32,
    plan_mix: f32,
    glide: f32,
    substituted: Option<&'static str>,
    delayed: Vec<f32>,
    wet: Vec<f32>,
}

impl ReverbEffect {
    pub(crate) fn new(params: &ReverbParams, sample_rate: f32) -> Result<Self, String> {
        ReverbEffect::validate(params)?;

        let design = params.space.design();
        let wet_gain = crate::dsp::gain_from_db(design.gain_db);
        let (core, substituted, wet_gain) = match design.engine {
            SpaceEngine::Fdn => (
                ReverbCore::Fdn(ReverbEffect::fdn(design.fdn, params.room)),
                None,
                wet_gain,
            ),
            #[cfg(feature = "native-fx")]
            SpaceEngine::Cloud(space) => (
                ReverbCore::Native(crate::fx::reverb_native::cloud(
                    &space,
                    params.room,
                    sample_rate,
                )?),
                None,
                wet_gain,
            ),
            #[cfg(feature = "native-fx")]
            SpaceEngine::Airwindows(space) => (
                ReverbCore::Native(crate::fx::airwindows::wet(
                    space.algorithm,
                    &space.values_at(params.room),
                    sample_rate,
                )?),
                None,
                wet_gain,
            ),
            SpaceEngine::Jpverb(space) => (
                ReverbCore::Native(crate::fx::reverb_faust::jpverb(
                    &space,
                    params.room,
                    sample_rate,
                )),
                None,
                wet_gain,
            ),
            #[cfg(not(feature = "native-fx"))]
            SpaceEngine::Cloud(_) | SpaceEngine::Airwindows(_) => (
                ReverbCore::Fdn(ReverbEffect::fdn(design.fdn, params.room)),
                Some(params.space.name()),
                1.0,
            ),
        };
        let filter = |hz: f32, highpass: bool| -> Option<Biquad> {
            if hz <= 0.0 {
                return None;
            }

            let frequency = hz.min(MAX_FILTER_HZ.min(sample_rate * 0.45));

            Some(if highpass {
                Biquad::highpass(sample_rate, frequency, RETURN_FILTER_Q)
            } else {
                Biquad::lowpass(sample_rate, frequency, RETURN_FILTER_Q)
            })
        };

        let latency = match &core {
            ReverbCore::Native(engine) => engine.latency_frames(),
            ReverbCore::Fdn(_) => 0,
        };

        Ok(Self {
            predelay: Predelay::new(params.predelay_frames.saturating_sub(latency)),
            core,
            low_cut: [
                filter(params.low_cut_hz, true),
                filter(params.low_cut_hz, true),
            ],
            high_cut: [
                filter(params.high_cut_hz, false),
                filter(params.high_cut_hz, false),
            ],
            wet_gain,
            mix: params.mix,
            target_mix: params.mix,
            plan_mix: params.mix,
            glide: 1.0 - libm::expf(-1.0 / (0.005 * sample_rate)),
            substituted,
            delayed: vec![0.0; CHUNK_FRAMES * 2],
            wet: vec![0.0; CHUNK_FRAMES * 2],
        })
    }

    fn validate(params: &ReverbParams) -> Result<(), String> {
        if !(0.0..=1.0).contains(&params.room) || !params.room.is_finite() {
            return Err("reverb.room must be within 0..1".into());
        }

        if !(0.0..=1.0).contains(&params.mix) || !params.mix.is_finite() {
            return Err("reverb.mix must be within 0..1".into());
        }

        if params.predelay_frames > MAX_PREDELAY_FRAMES {
            return Err(format!(
                "reverb.predelayFrames must be at most {MAX_PREDELAY_FRAMES}"
            ));
        }

        for (name, hz) in [
            ("lowCutHz", params.low_cut_hz),
            ("highCutHz", params.high_cut_hz),
        ] {
            if !(0.0..=MAX_FILTER_HZ).contains(&hz) || !hz.is_finite() {
                return Err(format!(
                    "reverb.{name} must be within 0..{MAX_FILTER_HZ} (0 = off)"
                ));
            }
        }

        Ok(())
    }

    fn fdn((size, damping): (f32, f32), room: f32) -> Box<FdnCore> {
        Box::new(FdnCore::new(
            (size + (room - 0.5) * 0.5).clamp(0.0, 1.0),
            damping,
            1.0,
        ))
    }

    fn filter(stage: &mut Option<Biquad>, value: f32) -> f32 {
        match stage {
            Some(filter) => filter.next(value),
            None => value,
        }
    }
}

impl Effect for ReverbEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32) {
        let mut start = 0;

        while start < frames {
            let count = (frames - start).min(CHUNK_FRAMES);
            let samples = count * 2;
            let chunk = &input[start * 2..start * 2 + samples];

            for frame in 0..count {
                let (left, right) = self
                    .predelay
                    .process(chunk[frame * 2], chunk[frame * 2 + 1]);

                self.delayed[frame * 2] = left;
                self.delayed[frame * 2 + 1] = right;
            }

            match &mut self.core {
                ReverbCore::Fdn(core) => {
                    for frame in 0..count {
                        let (left, right) =
                            core.process(self.delayed[frame * 2], self.delayed[frame * 2 + 1]);

                        self.wet[frame * 2] = left;
                        self.wet[frame * 2 + 1] = right;
                    }
                }
                ReverbCore::Native(core) => core.render(
                    &self.delayed[..samples],
                    &mut self.wet[..samples],
                    count,
                    sample_rate,
                ),
            }

            for frame in 0..count {
                self.mix += (self.target_mix - self.mix) * self.glide;

                for channel in 0..2 {
                    let index = frame * 2 + channel;
                    let wet = ReverbEffect::filter(
                        &mut self.high_cut[channel],
                        ReverbEffect::filter(
                            &mut self.low_cut[channel],
                            self.wet[index] * self.wet_gain,
                        ),
                    );

                    output[start * 2 + index] =
                        flush_denormal(chunk[index] * (1.0 - self.mix) + wet * self.mix);
                }
            }

            start += count;
        }
    }

    fn reset(&mut self) {
        self.predelay.reset();

        for stage in self
            .low_cut
            .iter_mut()
            .chain(self.high_cut.iter_mut())
            .flatten()
        {
            stage.reset();
        }

        match &mut self.core {
            ReverbCore::Fdn(core) => core.reset(),
            ReverbCore::Native(core) => core.reset(),
        }
    }

    fn substitutes_for(&self) -> Option<&'static str> {
        self.substituted
    }

    fn automate(&mut self, param: crate::plan::AutomationParam, value: f32) {
        if param == crate::plan::AutomationParam::Mix {
            self.target_mix = value.clamp(0.0, 1.0);
        }
    }

    fn automation_reset(&mut self) {
        self.mix = self.plan_mix;
        self.target_mix = self.plan_mix;
    }
}
