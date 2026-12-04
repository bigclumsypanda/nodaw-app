use crate::dsp::flush_denormal;

#[derive(Clone, Debug)]
pub struct DelayLine {
    buffer: Vec<f32>,
    write: usize,
    delay: usize,
    feedback: f32,
}

impl DelayLine {
    pub fn new(max_frames: usize) -> Self {
        Self {
            buffer: vec![0.0; max_frames.max(1) + 1],
            write: 0,
            delay: 0,
            feedback: 0.0,
        }
    }

    pub fn reset(&mut self) {
        for sample in &mut self.buffer {
            *sample = 0.0;
        }

        self.write = 0;
    }

    pub fn set_delay(&mut self, frames: usize) {
        self.delay = frames.min(self.buffer.len() - 1);
    }

    pub fn set_feedback(&mut self, feedback: f32) {
        self.feedback = feedback.clamp(0.0, 0.95);
    }

    #[inline(always)]
    pub fn read(&self) -> f32 {
        let read = (self.write + self.buffer.len() - self.delay) % self.buffer.len();

        self.buffer[read]
    }

    #[inline(always)]
    pub fn write(&mut self, input: f32) -> f32 {
        if self.delay == 0 {
            self.buffer[self.write] = flush_denormal(input);
            self.write = (self.write + 1) % self.buffer.len();

            return input;
        }

        let delayed =
            self.buffer[(self.write + self.buffer.len() - self.delay) % self.buffer.len()];
        self.buffer[self.write] = flush_denormal(input + delayed * self.feedback);
        self.write = (self.write + 1) % self.buffer.len();

        delayed
    }
}
