const DECLICK_FRAMES: u32 = 192;

#[derive(Default)]
pub struct WrapDeclick {
    last: [f32; 2],
    armed: bool,
    cut: [f32; 2],
    remaining: u32,
}

impl WrapDeclick {
    pub fn wrapped(&mut self) {
        self.armed = true;
    }

    pub fn clear(&mut self) {
        *self = Self::default();
    }

    pub fn process(&mut self, out: &mut [f32]) {
        let frames = out.len() / 2;

        if frames == 0 {
            return;
        }

        if std::mem::take(&mut self.armed) {
            self.cut = self.last;
            self.remaining = DECLICK_FRAMES;
        }

        for frame in out.chunks_exact_mut(2) {
            if self.remaining == 0 {
                break;
            }

            let progress = (DECLICK_FRAMES - self.remaining) as f32 / DECLICK_FRAMES as f32;
            let weight = 0.5 * (1.0 + libm::cosf(core::f32::consts::PI * progress));

            frame[0] += self.cut[0] * weight;
            frame[1] += self.cut[1] * weight;
            self.remaining -= 1;
        }

        self.last = [out[frames * 2 - 2], out[frames * 2 - 1]];
    }
}

#[cfg(test)]
mod tests {
    use super::WrapDeclick;

    #[test]
    fn the_audio_a_wrap_cuts_fades_out_on_top_of_the_new_audio() {
        let mut declick = WrapDeclick::default();
        let mut before = [0.5f32; 64];
        let mut silent = [0.0f32; 512];

        declick.process(&mut before);
        declick.wrapped();
        declick.process(&mut silent);

        assert!((silent[0] - 0.5).abs() < 1.0e-6, "starts at the cut level");
        assert!(
            silent
                .windows(2)
                .all(|pair| (pair[1] - pair[0]).abs() < 0.02),
            "no step"
        );
        assert!(silent[511].abs() < 1.0e-6, "faded out");

        let mut attack = [0.8f32; 8];

        declick.clear();
        declick.wrapped();
        declick.process(&mut attack);

        assert!(
            (attack[0] - 0.8).abs() < 1.0e-6,
            "the new attack stays whole"
        );
    }
}
