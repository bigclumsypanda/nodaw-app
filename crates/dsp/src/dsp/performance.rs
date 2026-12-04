use super::Smoothed;

pub const CC_EXPRESSION: u8 = 11;

pub const CC_MODULATION: u8 = 1;

pub const VIBRATO_HZ: f64 = 5.0;

pub const VIBRATO_MAX_SEMITONES: f32 = 0.5;

const CONTROL_RAMP_FRAMES: u32 = 240;

#[inline]
pub fn expression_gain(value: u8) -> f32 {
    let normalized = f32::from(value.min(127)) / 127.0;

    normalized * normalized
}

pub struct PerformanceControls {
    expression: Smoothed,
    vibrato_depth: Smoothed,
    vibrato_phase: f64,
}

impl Default for PerformanceControls {
    fn default() -> Self {
        Self::new()
    }
}

impl PerformanceControls {
    pub fn new() -> Self {
        Self {
            expression: Smoothed::new(1.0),
            vibrato_depth: Smoothed::new(0.0),
            vibrato_phase: 0.0,
        }
    }

    pub fn control(&mut self, controller: u8, value: u8) -> bool {
        let normalized = f32::from(value.min(127)) / 127.0;

        match controller {
            CC_EXPRESSION => self
                .expression
                .set_target(expression_gain(value), CONTROL_RAMP_FRAMES),
            CC_MODULATION => self
                .vibrato_depth
                .set_target(normalized * VIBRATO_MAX_SEMITONES, CONTROL_RAMP_FRAMES),
            _ => return false,
        }

        true
    }

    #[inline(always)]
    pub fn tick(&mut self, sample_rate: f32) -> (f32, f32) {
        let gain = self.expression.tick();
        let depth = self.vibrato_depth.tick();

        if depth == 0.0 {
            return (gain, 0.0);
        }

        let vibrato = depth * libm::sin(self.vibrato_phase) as f32;

        self.vibrato_phase += core::f64::consts::TAU * VIBRATO_HZ / f64::from(sample_rate);

        if self.vibrato_phase >= core::f64::consts::TAU {
            self.vibrato_phase -= core::f64::consts::TAU;
        }

        (gain, vibrato)
    }

    pub fn reset(&mut self) {
        self.expression.snap(1.0);
        self.vibrato_depth.snap(0.0);
        self.vibrato_phase = 0.0;
    }
}
