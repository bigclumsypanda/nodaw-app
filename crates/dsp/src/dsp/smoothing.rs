#[derive(Clone, Copy, Debug)]
pub struct Smoothed {
    current: f32,
    target: f32,
    step: f32,
    samples_left: u32,
}

impl Smoothed {
    pub fn new(value: f32) -> Self {
        Self {
            current: value,
            target: value,
            step: 0.0,
            samples_left: 0,
        }
    }

    pub fn value(&self) -> f32 {
        self.current
    }

    pub fn target(&self) -> f32 {
        self.target
    }

    pub fn set_target(&mut self, value: f32, ramp_samples: u32) {
        self.target = value;

        if ramp_samples == 0 || value == self.current {
            self.current = value;
            self.step = 0.0;
            self.samples_left = 0;

            return;
        }

        self.step = (value - self.current) / ramp_samples as f32;
        self.samples_left = ramp_samples;
    }

    pub fn snap(&mut self, value: f32) {
        self.current = value;
        self.target = value;
        self.step = 0.0;
        self.samples_left = 0;
    }

    #[inline(always)]
    pub fn tick(&mut self) -> f32 {
        if self.samples_left > 0 {
            self.samples_left -= 1;
            self.current += self.step;

            if self.samples_left == 0 {
                self.current = self.target;
            }
        }

        self.current
    }
}
