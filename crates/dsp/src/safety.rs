use crate::diagnostics::{DiagnosticKind, Diagnostics};
use crate::dsp::flush_denormal;
use crate::dsp::oversample::TruePeakMeter;

pub const SAFETY_CEILING_DB: f32 = -0.3;
pub const SAFETY_CEILING: f32 = 0.966_050_9;

const DC_R: f32 = 0.999_345;
const DC_MEAN_SECONDS: f32 = 10.0;
const DC_ENGAGE: f32 = 0.005;
const DC_RELEASE: f32 = 0.003;

pub struct SafetyStage {
    ceiling: f32,
    dc_left: DcGuard,
    dc_right: DcGuard,
    backstop: Backstop,
    peak_left: TruePeakMeter,
    peak_right: TruePeakMeter,
    engaged: bool,
    last_non_finite: bool,
}

impl Default for SafetyStage {
    fn default() -> Self {
        Self::new()
    }
}

impl SafetyStage {
    pub fn new() -> Self {
        Self {
            ceiling: SAFETY_CEILING,
            dc_left: DcGuard::new(),
            dc_right: DcGuard::new(),
            backstop: Backstop::new(),
            peak_left: TruePeakMeter::new(),
            peak_right: TruePeakMeter::new(),
            engaged: false,
            last_non_finite: false,
        }
    }

    pub fn reset(&mut self) {
        self.dc_left.reset();
        self.dc_right.reset();
        self.backstop.reset();
        self.peak_left.reset();
        self.peak_right.reset();
        self.engaged = false;
        self.last_non_finite = false;
    }

    #[inline(always)]
    pub fn process(
        &mut self,
        left: f32,
        right: f32,
        diagnostics: &mut Diagnostics,
        frame: u64,
        track: Option<u16>,
    ) -> (f32, f32) {
        if !left.is_finite() || !right.is_finite() {
            if !self.last_non_finite {
                diagnostics.push(frame, DiagnosticKind::NonFinite, track);
                self.last_non_finite = true;
            }

            return (0.0, 0.0);
        }

        self.last_non_finite = false;
        let left = self.dc_left.next(left);
        let right = self.dc_right.next(right);

        let true_peak = self.peak_left.next(left).max(self.peak_right.next(right));
        let gain = self.backstop.gain(true_peak, self.ceiling);

        if gain < 1.0 {
            if !self.engaged {
                diagnostics.push(frame, DiagnosticKind::CeilingEngaged, track);
                self.engaged = true;
            }
        } else {
            self.engaged = false;
        }

        (
            (left * gain).clamp(-self.ceiling, self.ceiling),
            (right * gain).clamp(-self.ceiling, self.ceiling),
        )
    }

    pub fn ceiling(&self) -> f32 {
        self.ceiling
    }
}

// Engages only on real DC: an always-on high-pass raises the inter-sample peak and breaks the chain's true-peak ceiling.
struct DcGuard {
    previous_input: f32,
    previous_output: f32,
    mean: f32,
    mean_coeff: f32,
    engaged: bool,
    mix: f32,
    mix_coeff: f32,
}

impl DcGuard {
    fn new() -> Self {
        let sample_rate = 48_000.0f32;

        Self {
            previous_input: 0.0,
            previous_output: 0.0,
            mean: 0.0,
            mean_coeff: 1.0 - libm::expf(-1.0 / (DC_MEAN_SECONDS * sample_rate)),
            engaged: false,
            mix: 0.0,
            mix_coeff: 1.0 - libm::expf(-1.0 / (0.005 * sample_rate)),
        }
    }

    fn reset(&mut self) {
        self.previous_input = 0.0;
        self.previous_output = 0.0;
        self.mean = 0.0;
        self.engaged = false;
        self.mix = 0.0;
    }

    #[inline(always)]
    fn next(&mut self, input: f32) -> f32 {
        let filtered = input - self.previous_input + DC_R * self.previous_output;

        self.previous_input = input;
        self.previous_output = flush_denormal(filtered);
        self.mean += (input - self.mean) * self.mean_coeff;

        if self.mean.abs() > DC_ENGAGE {
            self.engaged = true;
        } else if self.mean.abs() < DC_RELEASE {
            self.engaged = false;
        }

        let target = if self.engaged { 1.0 } else { 0.0 };

        self.mix += (target - self.mix) * self.mix_coeff;

        input * (1.0 - self.mix) + filtered * self.mix
    }
}

struct Backstop {
    envelope: f32,
    attack: f32,
    release: f32,
}

impl Backstop {
    fn new() -> Self {
        let sample_rate = 48_000.0f32;

        Self {
            envelope: 0.0,
            attack: 1.0 - libm::expf(-1.0 / (0.001 * sample_rate)),
            release: 1.0 - libm::expf(-1.0 / (0.100 * sample_rate)),
        }
    }

    fn reset(&mut self) {
        self.envelope = 0.0;
    }

    #[inline(always)]
    fn gain(&mut self, true_peak: f32, ceiling: f32) -> f32 {
        let coefficient = if true_peak > self.envelope {
            self.attack
        } else {
            self.release
        };
        self.envelope += coefficient * (true_peak - self.envelope);

        if self.envelope > ceiling {
            ceiling / self.envelope
        } else {
            1.0
        }
    }
}
