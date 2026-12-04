use super::conv::{Block, CHUNK};
use super::model::Model;
use crate::dsp::oversample::bessel_i0;
use crate::plan::INTERNAL_SAMPLE_RATE;

const TAPS: usize = 32;
const KAISER_BETA: f32 = 8.0;
const MAX_FACTOR: usize = 640;
const QUEUE_RESERVE: usize = 4;
const QUEUE: usize = 4 * CHUNK;

#[derive(Clone)]
struct Polyphase {
    up: usize,
    down: usize,
    coefficients: Vec<f32>,
    history: [f32; TAPS],
    newest: usize,
    offset: usize,
}

impl Polyphase {
    fn new(from: u32, to: u32) -> Result<Self, String> {
        let divisor = gcd(from as usize, to as usize);
        let (up, down) = (to as usize / divisor, from as usize / divisor);

        if up > MAX_FACTOR || down > MAX_FACTOR {
            return Err(format!("cannot convert between {from} Hz and {to} Hz"));
        }

        let length = up * TAPS;
        let cutoff = 0.45 / up.max(down) as f32;
        let center = (length - 1) as f32 / 2.0;
        let normalizer = bessel_i0(KAISER_BETA);
        let mut coefficients = vec![0.0f32; length];

        for phase in 0..up {
            for tap in 0..TAPS {
                let index = phase + up * tap;
                let x = index as f32 - center;
                let sinc = if x.abs() < 1.0e-6 {
                    2.0 * cutoff
                } else {
                    libm::sinf(2.0 * core::f32::consts::PI * cutoff * x)
                        / (core::f32::consts::PI * x)
                };
                let position = 2.0 * index as f32 / (length - 1) as f32 - 1.0;
                let window =
                    bessel_i0(KAISER_BETA * libm::sqrtf((1.0 - position * position).max(0.0)))
                        / normalizer;
                coefficients[phase * TAPS + tap] = sinc * window * up as f32;
            }
        }

        Ok(Self {
            up,
            down,
            coefficients,
            history: [0.0; TAPS],
            newest: 0,
            offset: 0,
        })
    }

    fn delay(&self) -> f32 {
        (self.up * TAPS - 1) as f32 / 2.0 / self.down as f32
    }

    #[inline]
    fn push(&mut self, sample: f32, mut emit: impl FnMut(f32)) {
        self.newest = (self.newest + 1) % TAPS;
        self.history[self.newest] = sample;

        while self.offset < self.up {
            let branch = &self.coefficients[self.offset * TAPS..][..TAPS];
            let mut sum = 0.0;

            for (tap, &coefficient) in branch.iter().enumerate() {
                sum += coefficient * self.history[(self.newest + TAPS - tap) % TAPS];
            }

            emit(sum);
            self.offset += self.down;
        }

        self.offset -= self.up;
    }
}

pub(crate) fn check_rate(rate: f64) -> Result<(), String> {
    if !rate.is_finite() || rate.fract() != 0.0 || !(8_000.0..=384_000.0).contains(&rate) {
        return Err(format!("unsupported capture sample rate {rate} Hz"));
    }

    let engine = INTERNAL_SAMPLE_RATE as usize;
    let divisor = gcd(rate as usize, engine);

    if rate as usize / divisor > MAX_FACTOR || engine / divisor > MAX_FACTOR {
        return Err(format!("cannot convert between {rate} Hz and {engine} Hz"));
    }

    Ok(())
}

fn gcd(a: usize, b: usize) -> usize {
    if b == 0 {
        a
    } else {
        gcd(b, a % b)
    }
}

#[derive(Clone)]
pub(crate) struct RateBridge {
    down: Vec<Polyphase>,
    up: Vec<Polyphase>,
    pending: Block,
    pending_frames: usize,
    burst: usize,
    queue: Vec<f32>,
    read: usize,
    filled: usize,
    latency: u32,
}

impl RateBridge {
    pub(crate) fn new(rate: f64, inputs: usize, outputs: usize) -> Result<Self, String> {
        check_rate(rate)?;
        let model_rate = rate as u32;
        let engine = INTERNAL_SAMPLE_RATE;
        let down = (0..inputs)
            .map(|_| Polyphase::new(engine, model_rate))
            .collect::<Result<Vec<_>, _>>()?;
        let up = (0..outputs)
            .map(|_| Polyphase::new(model_rate, engine))
            .collect::<Result<Vec<_>, _>>()?;
        let ratio = INTERNAL_SAMPLE_RATE as f32 / rate as f32;
        let latency =
            (down[0].delay() * ratio + up[0].delay()).round() as u32 + QUEUE_RESERVE as u32;

        let burst = down[0].up.div_ceil(down[0].down);

        if burst >= CHUNK / 2 {
            return Err(format!("unsupported model sample rate {rate} Hz"));
        }

        Ok(Self {
            down,
            up,
            pending: Block::new(inputs),
            pending_frames: 0,
            burst,
            queue: vec![0.0; outputs * QUEUE],
            read: 0,
            filled: QUEUE_RESERVE,
            latency,
        })
    }

    pub(crate) fn latency(&self) -> u32 {
        self.latency
    }

    pub(crate) fn process(
        &mut self,
        model: &mut Model,
        input: &Block,
        output: &mut Block,
        n: usize,
    ) {
        for frame in 0..n {
            let mut produced = 0;

            for (channel, resampler) in self.down.iter_mut().enumerate() {
                let pending = &mut self.pending;
                let start = self.pending_frames;
                let mut count = 0;
                resampler.push(input.row(channel)[frame], |sample| {
                    pending.row_mut(channel)[start + count] = sample;
                    count += 1;
                });
                produced = count;
            }

            self.pending_frames += produced;

            if self.pending_frames + self.burst > CHUNK {
                self.run(model);
            }
        }

        self.run(model);

        for frame in 0..n {
            for channel in 0..self.up.len() {
                output.row_mut(channel)[frame] =
                    self.queue[channel * QUEUE + (self.read + frame) % QUEUE];
            }
        }

        self.read = (self.read + n) % QUEUE;
        self.filled = self.filled.saturating_sub(n);
    }

    fn run(&mut self, model: &mut Model) {
        if self.pending_frames == 0 {
            return;
        }

        model.process(&self.pending, self.pending_frames);
        let base = self.read + self.filled;
        let mut written = 0;

        for (channel, resampler) in self.up.iter_mut().enumerate() {
            let queue = &mut self.queue[channel * QUEUE..(channel + 1) * QUEUE];
            let mut count = 0;

            for &sample in &model.output().row(channel)[..self.pending_frames] {
                resampler.push(sample, |value| {
                    queue[(base + count) % QUEUE] = value;
                    count += 1;
                });
            }

            written = count;
        }

        self.filled += written;
        self.pending_frames = 0;
    }

    pub(crate) fn reset(&mut self, rest: &[f32; 2]) {
        for resampler in self.down.iter_mut() {
            resampler.history = [0.0; TAPS];
            resampler.newest = 0;
            resampler.offset = 0;
        }

        for (channel, resampler) in self.up.iter_mut().enumerate() {
            resampler.history = [rest[channel]; TAPS];
            resampler.newest = 0;
            resampler.offset = 0;
            self.queue[channel * QUEUE..(channel + 1) * QUEUE].fill(rest[channel]);
        }

        self.pending_frames = 0;
        self.read = 0;
        self.filled = QUEUE_RESERVE;
    }
}
