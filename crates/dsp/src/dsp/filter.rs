#[derive(Clone, Debug)]
pub struct Svf {
    ic1: f32,
    ic2: f32,
    cutoff: f32,
    resonance: f32,
}

impl Svf {
    pub fn new(cutoff: f32, resonance: f32) -> Self {
        let mut filter = Self {
            ic1: 0.0,
            ic2: 0.0,
            cutoff: 1200.0,
            resonance: 0.7,
        };
        filter.set_cutoff(cutoff);
        filter.set_resonance(resonance);

        filter
    }

    pub fn reset(&mut self) {
        self.ic1 = 0.0;
        self.ic2 = 0.0;
    }

    pub fn set_cutoff(&mut self, cutoff: f32) {
        self.cutoff = cutoff.clamp(20.0, 20_000.0);
    }

    pub fn set_resonance(&mut self, resonance: f32) {
        self.resonance = resonance.clamp(0.05, 10.0);
    }

    #[inline(always)]
    pub fn next(&mut self, sample_rate: f32, input: f32) -> f32 {
        self.next_outputs(sample_rate, input).0
    }

    #[inline(always)]
    pub fn next_outputs(&mut self, sample_rate: f32, input: f32) -> (f32, f32, f32) {
        let g = libm::tanf(core::f32::consts::PI * self.cutoff / sample_rate);
        let k = 1.0 / self.resonance;
        let a1 = 1.0 / (1.0 + g * (g + k));
        let a2 = g * a1;
        let a3 = g * a2;
        let v3 = input - self.ic2;
        let v1 = a1 * self.ic1 + a2 * v3;
        let v2 = self.ic2 + a2 * self.ic1 + a3 * v3;
        self.ic1 = crate::dsp::flush_denormal(2.0 * v1 - self.ic1);
        self.ic2 = crate::dsp::flush_denormal(2.0 * v2 - self.ic2);
        let low = crate::dsp::flush_denormal(v2);
        let band = crate::dsp::flush_denormal(v1);
        let high = crate::dsp::flush_denormal(input - k * v1 - v2);

        (low, band, high)
    }
}
