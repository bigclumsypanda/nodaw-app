use std::sync::Arc;

use super::fft::Fft;

pub const PARTITION: usize = 128;
const FFT_SIZE: usize = 2 * PARTITION;
const BINS: usize = PARTITION + 1;
pub const MAX_TAPS: usize = 1 << 16;

pub struct Impulse {
    head: Vec<f32>,
    tail_re: Vec<f32>,
    tail_im: Vec<f32>,
    partitions: usize,
    fft: Arc<Fft>,
}

impl Impulse {
    pub fn new(taps: &[f32]) -> Result<Arc<Self>, String> {
        if taps.is_empty() || taps.len() > MAX_TAPS {
            return Err(format!("an impulse response needs 1..={MAX_TAPS} taps"));
        }

        let fft = Arc::new(Fft::new(FFT_SIZE));
        let head = taps[..taps.len().min(PARTITION)].to_vec();
        let tail = taps.get(PARTITION..).unwrap_or(&[]);
        let partitions = tail.len().div_ceil(PARTITION);
        let mut tail_re = Vec::with_capacity(partitions * BINS);
        let mut tail_im = Vec::with_capacity(partitions * BINS);
        let mut re = vec![0.0; FFT_SIZE];
        let mut im = vec![0.0; FFT_SIZE];

        for partition in tail.chunks(PARTITION) {
            re.fill(0.0);
            im.fill(0.0);
            re[..partition.len()].copy_from_slice(partition);
            fft.forward(&mut re, &mut im);
            tail_re.extend_from_slice(&re[..BINS]);
            tail_im.extend_from_slice(&im[..BINS]);
        }

        Ok(Arc::new(Self {
            head,
            tail_re,
            tail_im,
            partitions,
            fft,
        }))
    }
}

#[derive(Clone)]
pub struct Convolver {
    impulse: Arc<Impulse>,
    history: Vec<f32>,
    frame: Vec<f32>,
    fill: usize,
    spectra_re: Vec<f32>,
    spectra_im: Vec<f32>,
    newest: usize,
    tail: Vec<f32>,
    work_re: Vec<f32>,
    work_im: Vec<f32>,
}

impl Convolver {
    pub fn new(impulse: Arc<Impulse>) -> Self {
        let partitions = impulse.partitions.max(1);

        Self {
            history: vec![0.0; 2 * PARTITION],
            frame: vec![0.0; FFT_SIZE],
            fill: 0,
            spectra_re: vec![0.0; partitions * BINS],
            spectra_im: vec![0.0; partitions * BINS],
            newest: 0,
            tail: vec![0.0; PARTITION],
            work_re: vec![0.0; FFT_SIZE],
            work_im: vec![0.0; FFT_SIZE],
            impulse,
        }
    }

    pub fn copy_state_from(&mut self, other: &Self) {
        self.history.copy_from_slice(&other.history);
        self.frame.copy_from_slice(&other.frame);
        self.fill = other.fill;
        self.spectra_re.copy_from_slice(&other.spectra_re);
        self.spectra_im.copy_from_slice(&other.spectra_im);
        self.newest = other.newest;
        self.tail.copy_from_slice(&other.tail);
    }

    pub fn reset(&mut self) {
        self.history.fill(0.0);
        self.frame.fill(0.0);
        self.fill = 0;
        self.spectra_re.fill(0.0);
        self.spectra_im.fill(0.0);
        self.newest = 0;
        self.tail.fill(0.0);
    }

    pub fn process(&mut self, input: &[f32], output: &mut [f32]) {
        debug_assert_eq!(input.len(), output.len());
        let mut start = 0;

        while start < input.len() {
            let n = (input.len() - start).min(PARTITION - self.fill);
            self.run(&input[start..start + n], &mut output[start..start + n]);
            start += n;
        }
    }

    fn run(&mut self, input: &[f32], output: &mut [f32]) {
        let n = input.len();
        let head = &self.impulse.head;
        let past = PARTITION - 1;
        let at = past + self.fill;
        self.history[at..at + n].copy_from_slice(input);
        output.copy_from_slice(&self.tail[self.fill..self.fill + n]);

        for (tap, &weight) in head.iter().enumerate() {
            let source = &self.history[at - tap..at - tap + n];

            for (sum, &value) in output.iter_mut().zip(source) {
                *sum += weight * value;
            }
        }

        self.frame[PARTITION + self.fill..PARTITION + self.fill + n].copy_from_slice(input);
        self.fill += n;

        if self.fill == PARTITION {
            self.history.copy_within(PARTITION..PARTITION + past, 0);
            self.next_tail();
            self.frame.copy_within(PARTITION.., 0);
            self.fill = 0;
        }
    }

    fn next_tail(&mut self) {
        let impulse = &self.impulse;

        if impulse.partitions == 0 {
            return;
        }

        let fft = &impulse.fft;
        self.work_re.copy_from_slice(&self.frame);
        self.work_im.fill(0.0);
        fft.forward(&mut self.work_re, &mut self.work_im);
        self.newest = (self.newest + 1) % impulse.partitions;
        let slot = self.newest * BINS;
        self.spectra_re[slot..slot + BINS].copy_from_slice(&self.work_re[..BINS]);
        self.spectra_im[slot..slot + BINS].copy_from_slice(&self.work_im[..BINS]);
        let (sum_re, sum_im) = (&mut self.work_re[..BINS], &mut self.work_im[..BINS]);
        sum_re.fill(0.0);
        sum_im.fill(0.0);

        for partition in 0..impulse.partitions {
            let age = (self.newest + impulse.partitions - partition) % impulse.partitions;
            multiply_add(
                sum_re,
                sum_im,
                &self.spectra_re[age * BINS..][..BINS],
                &self.spectra_im[age * BINS..][..BINS],
                &impulse.tail_re[partition * BINS..][..BINS],
                &impulse.tail_im[partition * BINS..][..BINS],
            );
        }

        for bin in BINS..FFT_SIZE {
            self.work_re[bin] = self.work_re[FFT_SIZE - bin];
            self.work_im[bin] = -self.work_im[FFT_SIZE - bin];
        }

        fft.inverse(&mut self.work_re, &mut self.work_im);
        let scale = 1.0 / FFT_SIZE as f32;

        for (tail, &value) in self.tail.iter_mut().zip(&self.work_re[PARTITION..]) {
            *tail = value * scale;
        }
    }
}

#[inline(always)]
fn multiply_add(
    sum_re: &mut [f32],
    sum_im: &mut [f32],
    a_re: &[f32],
    a_im: &[f32],
    b_re: &[f32],
    b_im: &[f32],
) {
    #[cfg(target_arch = "x86_64")]
    {
        if std::is_x86_feature_detected!("avx") {
            // SAFETY: the CPU supports AVX (checked just above).
            unsafe { multiply_add_avx(sum_re, sum_im, a_re, a_im, b_re, b_im) };
            return;
        }
    }

    multiply_add_generic(sum_re, sum_im, a_re, a_im, b_re, b_im);
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx")]
fn multiply_add_avx(
    sum_re: &mut [f32],
    sum_im: &mut [f32],
    a_re: &[f32],
    a_im: &[f32],
    b_re: &[f32],
    b_im: &[f32],
) {
    multiply_add_generic(sum_re, sum_im, a_re, a_im, b_re, b_im);
}

#[inline(always)]
fn multiply_add_generic(
    sum_re: &mut [f32],
    sum_im: &mut [f32],
    a_re: &[f32],
    a_im: &[f32],
    b_re: &[f32],
    b_im: &[f32],
) {
    for bin in 0..sum_re.len() {
        sum_re[bin] += a_re[bin] * b_re[bin] - a_im[bin] * b_im[bin];
        sum_im[bin] += a_re[bin] * b_im[bin] + a_im[bin] * b_re[bin];
    }
}
