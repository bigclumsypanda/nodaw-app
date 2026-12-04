#[derive(Clone, Copy, Debug)]
pub struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    x1: f32,
    x2: f32,
    y1: f32,
    y2: f32,
}

impl Biquad {
    pub fn new() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            x1: 0.0,
            x2: 0.0,
            y1: 0.0,
            y2: 0.0,
        }
    }

    pub fn take_coefficients(&mut self, from: &Biquad) {
        self.b0 = from.b0;
        self.b1 = from.b1;
        self.b2 = from.b2;
        self.a1 = from.a1;
        self.a2 = from.a2;
    }

    pub fn reset(&mut self) {
        self.x1 = 0.0;
        self.x2 = 0.0;
        self.y1 = 0.0;
        self.y2 = 0.0;
    }

    pub fn highpass(sample_rate: f32, frequency: f32, q: f32) -> Self {
        Self::from_coefficients(compute_highpass(sample_rate, frequency, q))
    }

    pub fn lowpass(sample_rate: f32, frequency: f32, q: f32) -> Self {
        Self::from_coefficients(compute_lowpass(sample_rate, frequency, q))
    }

    pub fn low_shelf(sample_rate: f32, frequency: f32, q: f32, gain_db: f32) -> Self {
        Self::from_coefficients(compute_low_shelf(sample_rate, frequency, q, gain_db))
    }

    pub fn high_shelf(sample_rate: f32, frequency: f32, q: f32, gain_db: f32) -> Self {
        Self::from_coefficients(compute_high_shelf(sample_rate, frequency, q, gain_db))
    }

    pub fn peaking(sample_rate: f32, frequency: f32, q: f32, gain_db: f32) -> Self {
        Self::from_coefficients(compute_peaking(sample_rate, frequency, q, gain_db))
    }

    fn from_coefficients((b0, b1, b2, a0, a1, a2): (f32, f32, f32, f32, f32, f32)) -> Self {
        let mut filter = Self::new();

        filter.b0 = b0 / a0;
        filter.b1 = b1 / a0;
        filter.b2 = b2 / a0;
        filter.a1 = a1 / a0;
        filter.a2 = a2 / a0;

        filter
    }

    #[inline(always)]
    pub fn next(&mut self, input: f32) -> f32 {
        let output = self.b0 * input + self.b1 * self.x1 + self.b2 * self.x2
            - self.a1 * self.y1
            - self.a2 * self.y2;

        self.x2 = self.x1;
        self.x1 = input;
        self.y2 = self.y1;
        self.y1 = crate::dsp::flush_denormal(output);

        self.y1
    }
}

impl Default for Biquad {
    fn default() -> Self {
        Self::new()
    }
}

fn rbjs(
    sample_rate: f32,
    frequency: f32,
    q: f32,
    formulas: impl Fn(f32, f32) -> (f32, f32, f32),
) -> (f32, f32, f32, f32, f32, f32) {
    let omega = core::f32::consts::TAU * frequency.clamp(10.0, sample_rate * 0.45) / sample_rate;
    let cos = libm::cosf(omega);
    let alpha = libm::sinf(omega) / (2.0 * q.max(0.05));
    let (b0, b1, b2) = formulas(cos, alpha);

    (b0, b1, b2, 1.0 + alpha, -2.0 * cos, 1.0 - alpha)
}

fn compute_highpass(sample_rate: f32, frequency: f32, q: f32) -> (f32, f32, f32, f32, f32, f32) {
    rbjs(sample_rate, frequency, q, |cos, _| {
        ((1.0 + cos) / 2.0, -(1.0 + cos), (1.0 + cos) / 2.0)
    })
}

fn compute_lowpass(sample_rate: f32, frequency: f32, q: f32) -> (f32, f32, f32, f32, f32, f32) {
    rbjs(sample_rate, frequency, q, |cos, _| {
        ((1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0)
    })
}

fn compute_low_shelf(
    sample_rate: f32,
    frequency: f32,
    q: f32,
    gain_db: f32,
) -> (f32, f32, f32, f32, f32, f32) {
    let a = libm::exp10f(gain_db / 40.0);
    let omega = core::f32::consts::TAU * frequency.clamp(10.0, sample_rate * 0.45) / sample_rate;
    let cos = libm::cosf(omega);
    let alpha = libm::sinf(omega) / (2.0 * q.max(0.05));
    let beta = 2.0 * libm::sqrtf(a) * alpha;

    (
        a * ((a + 1.0) - (a - 1.0) * cos + beta),
        2.0 * a * ((a - 1.0) - (a + 1.0) * cos),
        a * ((a + 1.0) - (a - 1.0) * cos - beta),
        (a + 1.0) + (a - 1.0) * cos + beta,
        -2.0 * ((a - 1.0) + (a + 1.0) * cos),
        (a + 1.0) + (a - 1.0) * cos - beta,
    )
}

fn compute_high_shelf(
    sample_rate: f32,
    frequency: f32,
    q: f32,
    gain_db: f32,
) -> (f32, f32, f32, f32, f32, f32) {
    let a = libm::exp10f(gain_db / 40.0);
    let omega = core::f32::consts::TAU * frequency.clamp(10.0, sample_rate * 0.45) / sample_rate;
    let cos = libm::cosf(omega);
    let alpha = libm::sinf(omega) / (2.0 * q.max(0.05));
    let beta = 2.0 * libm::sqrtf(a) * alpha;

    (
        a * ((a + 1.0) + (a - 1.0) * cos + beta),
        -2.0 * a * ((a - 1.0) + (a + 1.0) * cos),
        a * ((a + 1.0) + (a - 1.0) * cos - beta),
        (a + 1.0) - (a - 1.0) * cos + beta,
        2.0 * ((a - 1.0) - (a + 1.0) * cos),
        (a + 1.0) - (a - 1.0) * cos - beta,
    )
}

fn compute_peaking(
    sample_rate: f32,
    frequency: f32,
    q: f32,
    gain_db: f32,
) -> (f32, f32, f32, f32, f32, f32) {
    let a = libm::exp10f(gain_db / 40.0);
    let omega = core::f32::consts::TAU * frequency.clamp(10.0, sample_rate * 0.45) / sample_rate;
    let cos = libm::cosf(omega);
    let alpha = libm::sinf(omega) / (2.0 * q.max(0.05));

    (
        1.0 + alpha * a,
        -2.0 * cos,
        1.0 - alpha * a,
        1.0 + alpha / a,
        -2.0 * cos,
        1.0 - alpha / a,
    )
}
