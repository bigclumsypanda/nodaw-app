// Own FFT, not rustfft: fixed multiply/add order and `libm` twiddles keep results bit-identical on every target.

pub const MAX_FFT: usize = 1 << 14;

pub struct Fft {
    size: usize,
    swaps: Vec<(u32, u32)>,
    twiddle_re: Vec<f32>,
    twiddle_im: Vec<f32>,
    inverse_im: Vec<f32>,
}

impl Fft {
    pub fn new(size: usize) -> Self {
        assert!(
            size.is_power_of_two() && (2..=MAX_FFT).contains(&size),
            "FFT size {size}"
        );
        let bits = size.trailing_zeros();
        let swaps = (0..size as u32)
            .map(|index| (index, index.reverse_bits() >> (32 - bits)))
            .filter(|(index, target)| index < target)
            .collect();
        let mut twiddle_re = Vec::with_capacity(size);
        let mut twiddle_im = Vec::with_capacity(size);
        let mut length = 8;

        while length <= size {
            for index in 0..length / 2 {
                let angle = -2.0 * core::f64::consts::PI * index as f64 / length as f64;
                twiddle_re.push(libm::cos(angle) as f32);
                twiddle_im.push(libm::sin(angle) as f32);
            }

            length *= 2;
        }

        Self {
            size,
            swaps,
            inverse_im: twiddle_im.iter().map(|value| -value).collect(),
            twiddle_re,
            twiddle_im,
        }
    }

    pub fn size(&self) -> usize {
        self.size
    }

    pub fn forward(&self, re: &mut [f32], im: &mut [f32]) {
        self.transform(re, im, false);
    }

    pub fn inverse(&self, re: &mut [f32], im: &mut [f32]) {
        self.transform(re, im, true);
    }

    fn transform(&self, re: &mut [f32], im: &mut [f32], inverse: bool) {
        let re = &mut re[..self.size];
        let im = &mut im[..self.size];

        for &(index, target) in &self.swaps {
            re.swap(index as usize, target as usize);
            im.swap(index as usize, target as usize);
        }

        #[cfg(target_arch = "x86_64")]
        {
            if std::is_x86_feature_detected!("avx") {
                // SAFETY: the CPU supports AVX (checked just above).
                unsafe { self.butterflies_avx(re, im, inverse) };
                return;
            }
        }

        self.butterflies(re, im, inverse);
    }

    #[cfg(target_arch = "x86_64")]
    #[target_feature(enable = "avx")]
    fn butterflies_avx(&self, re: &mut [f32], im: &mut [f32], inverse: bool) {
        self.butterflies(re, im, inverse);
    }

    #[inline(always)]
    fn butterflies(&self, re: &mut [f32], im: &mut [f32], inverse: bool) {
        first_stages(re, im, inverse);
        let mut length = 8;
        let mut table = 0;
        let twiddle_im = if inverse {
            &self.inverse_im
        } else {
            &self.twiddle_im
        };

        while length <= self.size {
            let half = length / 2;
            let w_re = &self.twiddle_re[table..table + half];
            let w_im = &twiddle_im[table..table + half];

            for (block_re, block_im) in re.chunks_exact_mut(length).zip(im.chunks_exact_mut(length))
            {
                let (low_re, high_re) = block_re.split_at_mut(half);
                let (low_im, high_im) = block_im.split_at_mut(half);

                for index in 0..half {
                    let (wr, wi) = (w_re[index], w_im[index]);
                    let t_re = wr * high_re[index] - wi * high_im[index];
                    let t_im = wr * high_im[index] + wi * high_re[index];
                    high_re[index] = low_re[index] - t_re;
                    high_im[index] = low_im[index] - t_im;
                    low_re[index] += t_re;
                    low_im[index] += t_im;
                }
            }

            table += half;
            length *= 2;
        }
    }
}

#[inline(always)]
fn first_stages(re: &mut [f32], im: &mut [f32], inverse: bool) {
    if re.len() == 2 {
        let (a, b) = (re[0], re[1]);
        re[0] = a + b;
        re[1] = a - b;
        let (a, b) = (im[0], im[1]);
        im[0] = a + b;
        im[1] = a - b;
        return;
    }

    for (r, i) in re.chunks_exact_mut(4).zip(im.chunks_exact_mut(4)) {
        let (s0r, s0i) = (r[0] + r[1], i[0] + i[1]);
        let (d0r, d0i) = (r[0] - r[1], i[0] - i[1]);
        let (s1r, s1i) = (r[2] + r[3], i[2] + i[3]);
        let (d1r, d1i) = (r[2] - r[3], i[2] - i[3]);
        let (t_re, t_im) = if inverse { (-d1i, d1r) } else { (d1i, -d1r) };
        r[0] = s0r + s1r;
        i[0] = s0i + s1i;
        r[2] = s0r - s1r;
        i[2] = s0i - s1i;
        r[1] = d0r + t_re;
        i[1] = d0i + t_im;
        r[3] = d0r - t_re;
        i[3] = d0i - t_im;
    }
}

#[cfg(test)]
mod tests {
    use super::Fft;

    #[test]
    fn matches_a_direct_transform_and_inverts() {
        for size in [2usize, 8, 64, 256] {
            let fft = Fft::new(size);
            let signal: Vec<f32> = (0..size)
                .map(|index| libm::sinf(index as f32 * 0.37) + 0.1 * index as f32)
                .collect();
            let mut re = signal.clone();
            let mut im = vec![0.0; size];
            fft.forward(&mut re, &mut im);

            for bin in 0..size {
                let (mut expected_re, mut expected_im) = (0.0f64, 0.0f64);

                for (index, &value) in signal.iter().enumerate() {
                    let angle = -2.0 * core::f64::consts::PI * (bin * index) as f64 / size as f64;
                    expected_re += value as f64 * angle.cos();
                    expected_im += value as f64 * angle.sin();
                }

                assert!(
                    (re[bin] as f64 - expected_re).abs() < 1e-3 * size as f64,
                    "{size}/{bin}"
                );
                assert!(
                    (im[bin] as f64 - expected_im).abs() < 1e-3 * size as f64,
                    "{size}/{bin}"
                );
            }

            fft.inverse(&mut re, &mut im);

            for (value, original) in re.iter().zip(&signal) {
                assert!((value / size as f32 - original).abs() < 1e-4);
            }
        }
    }
}
