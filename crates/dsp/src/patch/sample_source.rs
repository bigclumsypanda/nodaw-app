use std::sync::Arc;

use crate::sampler::wav::SampleData;

pub(super) struct SampleSource {
    data: Arc<SampleData>,
    level: f32,
    tune_cents: f32,
    start_frames: f64,
    keytrack: bool,
    position: f64,
    increment: f64,
}

impl SampleSource {
    pub(super) fn new(
        data: Arc<SampleData>,
        level: f32,
        tune_cents: f32,
        start_s: f32,
        keytrack: bool,
    ) -> Self {
        Self {
            data,
            level,
            tune_cents,
            start_frames: f64::from(start_s) * 48_000.0,
            keytrack,
            position: f64::MAX,
            increment: 1.0,
        }
    }

    pub(super) fn trigger(&mut self, note: u8) {
        let keyed = if self.keytrack {
            (f32::from(note) - 60.0) * 100.0
        } else {
            0.0
        };

        self.position = self.start_frames;
        self.increment = f64::from(libm::exp2f((self.tune_cents + keyed) / 1200.0));
    }

    pub(super) fn silence(&mut self) {
        self.position = f64::MAX;
    }

    pub(super) fn is_playing(&self) -> bool {
        self.position < self.data.frames as f64
    }

    #[inline(always)]
    pub(super) fn next(&mut self, pitch_mod: f32) -> f32 {
        if !self.is_playing() {
            return 0.0;
        }

        let value = if self.data.channels == 2 {
            0.5 * (self.data.read(self.position, 0) + self.data.read(self.position, 1))
        } else {
            self.data.read(self.position, 0)
        };

        self.position += self.increment * f64::from(libm::exp2f(pitch_mod / 12.0));

        value * self.level
    }
}
