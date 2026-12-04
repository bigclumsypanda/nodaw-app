use crate::plan::INTERNAL_SAMPLE_RATE;

pub const TAIL_AUDIBLE: f32 = 1.0e-3;

pub const TAIL_HOLD_SECONDS: f32 = 0.1;

pub const TAIL_HOLD_FRAMES: u64 = (TAIL_HOLD_SECONDS * INTERNAL_SAMPLE_RATE as f32) as u64;

#[derive(Clone, Copy, Debug, Default)]
pub struct TailWatch {
    quiet_frames: u64,
}

impl TailWatch {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reset(&mut self) {
        self.quiet_frames = 0;
    }

    pub fn ended(&mut self, block: &[f32], frames_per_second: u32) -> bool {
        let audible = block.iter().any(|sample| sample.abs() >= TAIL_AUDIBLE);

        if audible {
            self.quiet_frames = 0;

            return false;
        }

        self.quiet_frames += (block.len() / 2) as u64;

        self.quiet_frames * INTERNAL_SAMPLE_RATE as u64
            >= TAIL_HOLD_FRAMES * frames_per_second as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tail_ends_after_the_hold_under_the_audible_level() {
        let mut watch = TailWatch::new();
        let block = |level: f32| vec![level; 1_200 * 2];

        assert!(!watch.ended(&block(0.01), INTERNAL_SAMPLE_RATE));
        assert!(!watch.ended(&block(5.0e-4), INTERNAL_SAMPLE_RATE));
        assert!(!watch.ended(&block(5.0e-4), INTERNAL_SAMPLE_RATE));
        assert!(!watch.ended(&block(5.0e-4), INTERNAL_SAMPLE_RATE));
        assert!(watch.ended(&block(5.0e-4), INTERNAL_SAMPLE_RATE));

        watch.reset();
        assert!(!watch.ended(&block(0.0), INTERNAL_SAMPLE_RATE));
    }
}
