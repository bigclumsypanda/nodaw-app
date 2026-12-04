use super::weights::WeightReader;

pub(crate) const CHUNK: usize = 64;

const LANES: usize = 64;

#[derive(Clone)]
pub(crate) struct Block {
    rows: usize,
    data: Vec<f32>,
}

impl Block {
    pub(crate) fn new(rows: usize) -> Self {
        Self {
            rows,
            data: vec![0.0; rows * CHUNK],
        }
    }

    pub(crate) fn rows(&self) -> usize {
        self.rows
    }

    #[inline(always)]
    pub(crate) fn row(&self, row: usize) -> &[f32] {
        &self.data[row * CHUNK..(row + 1) * CHUNK]
    }

    #[inline(always)]
    pub(crate) fn row_mut(&mut self, row: usize) -> &mut [f32] {
        &mut self.data[row * CHUNK..(row + 1) * CHUNK]
    }

    #[inline(always)]
    pub(crate) fn row_pair_mut(&mut self, first: usize, second: usize) -> (&mut [f32], &mut [f32]) {
        let (head, tail) = self.data.split_at_mut(second * CHUNK);
        (
            &mut head[first * CHUNK..(first + 1) * CHUNK],
            &mut tail[..CHUNK],
        )
    }

    pub(crate) fn copy_rows(&mut self, source: &Block, rows: usize, n: usize) {
        for row in 0..rows {
            self.row_mut(row)[..n].copy_from_slice(&source.row(row)[..n]);
        }
    }
}

#[derive(Clone)]
struct History {
    lookback: usize,
    stride: usize,
    position: usize,
    data: Vec<f32>,
}

impl History {
    fn new(channels: usize, lookback: usize) -> Self {
        let stride = 2 * lookback + CHUNK;

        Self {
            lookback,
            stride,
            position: lookback,
            data: vec![0.0; channels * stride],
        }
    }

    fn write(&mut self, input: &Block, channels: usize, n: usize) {
        if self.position + n > self.stride {
            for channel in 0..channels {
                let base = channel * self.stride;
                self.data.copy_within(
                    base + self.position - self.lookback..base + self.position,
                    base,
                );
            }

            self.position = self.lookback;
        }

        for channel in 0..channels {
            let start = channel * self.stride + self.position;
            self.data[start..start + n].copy_from_slice(&input.row(channel)[..n]);
        }
    }

    #[inline(always)]
    fn tap(&self, channel: usize, back: usize, n: usize) -> &[f32] {
        let start = channel * self.stride + self.position - back;
        &self.data[start..start + n]
    }

    fn advance(&mut self, n: usize) {
        self.position += n;
    }

    fn copy_state_from(&mut self, other: &Self) {
        self.position = other.position;
        self.data.copy_from_slice(&other.data);
    }
}

struct Taps<'a> {
    weights: &'a [f32],
    kernel: usize,
    dilation: usize,
    per_input: usize,
    first_input: usize,
}

impl Taps<'_> {
    #[inline(always)]
    fn sums<'s, const L: usize>(
        &self,
        start: usize,
        source: &impl Fn(usize, usize) -> &'s [f32],
    ) -> [f32; L] {
        let mut sums = [0.0f32; L];

        for tap in 0..self.kernel {
            let back = self.dilation * (self.kernel - 1 - tap);
            let row = &self.weights[tap * self.per_input..][..self.per_input];

            for (offset, &weight) in row.iter().enumerate() {
                let values = &source(self.first_input + offset, back)[start..start + L];

                for (sum, &value) in sums.iter_mut().zip(values) {
                    *sum += weight * value;
                }
            }
        }

        sums
    }
}

#[derive(Clone)]
pub(crate) struct Conv {
    inputs: usize,
    outputs: usize,
    kernel: usize,
    dilation: usize,
    inputs_per_group: usize,
    outputs_per_group: usize,
    weights: Vec<f32>,
    bias: Vec<f32>,
    history: Option<History>,
    pub(crate) out: Block,
}

impl Conv {
    pub(crate) fn read(
        reader: &mut WeightReader,
        inputs: usize,
        outputs: usize,
        kernel: usize,
        dilation: usize,
        groups: usize,
        bias: bool,
    ) -> Result<Self, String> {
        if groups == 0 || !inputs.is_multiple_of(groups) || !outputs.is_multiple_of(groups) {
            return Err(format!(
                "{inputs}→{outputs} channels do not split into {groups} groups"
            ));
        }

        if kernel == 0 || dilation == 0 {
            return Err("kernel size and dilation must be at least 1".into());
        }

        let lookback = dilation * (kernel - 1);
        let history = if lookback > 0 {
            inputs.saturating_mul(lookback.saturating_mul(2).saturating_add(CHUNK))
        } else {
            0
        };
        reader.reserve(outputs.saturating_mul(CHUNK).saturating_add(history))?;
        let inputs_per_group = inputs / groups;
        let outputs_per_group = outputs / groups;
        let raw = reader.take(outputs * inputs_per_group * kernel)?;
        let mut weights = vec![0.0; raw.len()];

        for output in 0..outputs {
            for input in 0..inputs_per_group {
                for tap in 0..kernel {
                    weights[(output * kernel + tap) * inputs_per_group + input] =
                        raw[(output * inputs_per_group + input) * kernel + tap];
                }
            }
        }

        Ok(Self {
            inputs,
            outputs,
            kernel,
            dilation,
            inputs_per_group,
            outputs_per_group,
            weights,
            bias: if bias {
                reader.take(outputs)?.to_vec()
            } else {
                Vec::new()
            },
            history: (lookback > 0).then(|| History::new(inputs, lookback)),
            out: Block::new(outputs),
        })
    }

    pub(crate) fn inputs(&self) -> usize {
        self.inputs
    }

    pub(crate) fn outputs(&self) -> usize {
        self.outputs
    }

    pub(crate) fn receptive_field(&self) -> usize {
        self.dilation * (self.kernel - 1)
    }

    pub(crate) fn process(&mut self, input: &Block, n: usize) {
        if let Some(history) = self.history.as_mut() {
            history.write(input, self.inputs, n);
        }

        #[cfg(target_arch = "x86_64")]
        {
            if std::is_x86_feature_detected!("avx") {
                // SAFETY: the CPU supports AVX (checked just above).
                unsafe { self.accumulate_avx(input, n) };
            } else {
                self.accumulate(input, n);
            }
        }

        #[cfg(not(target_arch = "x86_64"))]
        self.accumulate(input, n);

        if let Some(history) = self.history.as_mut() {
            history.advance(n);
        }
    }

    #[cfg(target_arch = "x86_64")]
    #[target_feature(enable = "avx")]
    fn accumulate_avx(&mut self, input: &Block, n: usize) {
        self.accumulate(input, n);
    }

    // Sums taps and inputs in plain row-by-row order with no fused multiply-add: bit-identical at any vector width.
    #[inline(always)]
    fn accumulate(&mut self, input: &Block, n: usize) {
        let Self {
            kernel,
            dilation,
            inputs_per_group,
            outputs_per_group,
            weights,
            bias,
            history,
            out,
            ..
        } = self;
        let history = history.as_ref();
        let source = |channel: usize, back: usize| -> &[f32] {
            match history {
                Some(history) => history.tap(channel, back, n),
                None => &input.row(channel)[..n],
            }
        };

        for output in 0..out.rows() {
            let shape = Taps {
                weights: &weights[output * *kernel * *inputs_per_group..]
                    [..*kernel * *inputs_per_group],
                kernel: *kernel,
                dilation: *dilation,
                per_input: *inputs_per_group,
                first_input: (output / *outputs_per_group) * *inputs_per_group,
            };
            let acc = &mut out.row_mut(output)[..n];
            let mut start = 0;

            while start + LANES <= n {
                acc[start..start + LANES].copy_from_slice(&shape.sums::<LANES>(start, &source));
                start += LANES;
            }

            while start + 8 <= n {
                acc[start..start + 8].copy_from_slice(&shape.sums::<8>(start, &source));
                start += 8;
            }

            for (frame, slot) in acc.iter_mut().enumerate().skip(start) {
                *slot = shape.sums::<1>(frame, &source)[0];
            }

            if let Some(&bias) = bias.get(output) {
                acc.iter_mut().for_each(|sum| *sum += bias);
            }
        }
    }

    pub(crate) fn copy_state_from(&mut self, other: &Self) {
        if let (Some(history), Some(source)) = (self.history.as_mut(), other.history.as_ref()) {
            history.copy_state_from(source);
        }
    }
}

#[derive(Clone)]
pub(crate) struct Film {
    conv: Conv,
    dim: usize,
    shift: bool,
    pub(crate) out: Block,
}

impl Film {
    pub(crate) fn read(
        reader: &mut WeightReader,
        condition: usize,
        dim: usize,
        shift: bool,
        groups: usize,
    ) -> Result<Self, String> {
        reader.reserve(dim * CHUNK)?;

        Ok(Self {
            conv: Conv::read(
                reader,
                condition,
                if shift { 2 * dim } else { dim },
                1,
                1,
                groups,
                true,
            )?,
            dim,
            shift,
            out: Block::new(dim),
        })
    }

    pub(crate) fn apply(&mut self, target: &mut Block, condition: &Block, n: usize) {
        self.conv.process(condition, n);
        modulate(&self.conv.out, self.dim, self.shift, target, n);
    }

    pub(crate) fn apply_to(&mut self, input: &Block, condition: &Block, n: usize) {
        self.out.copy_rows(input, self.dim, n);
        self.conv.process(condition, n);
        modulate(&self.conv.out, self.dim, self.shift, &mut self.out, n);
    }
}

fn modulate(scale_shift: &Block, dim: usize, shift: bool, target: &mut Block, n: usize) {
    for row in 0..dim {
        let scale = &scale_shift.row(row)[..n];
        let values = &mut target.row_mut(row)[..n];

        if shift {
            let shift = &scale_shift.row(row + dim)[..n];

            for ((value, &scale), &shift) in values.iter_mut().zip(scale).zip(shift) {
                *value = *value * scale + shift;
            }
        } else {
            for (value, &scale) in values.iter_mut().zip(scale) {
                *value *= scale;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reference(conv: &Conv, input: &Block, n: usize) -> Vec<Vec<f32>> {
        (0..conv.outputs)
            .map(|output| {
                let first_input = (output / conv.outputs_per_group) * conv.inputs_per_group;
                let mut acc = vec![0.0f32; n];

                for tap in 0..conv.kernel {
                    let back = conv.dilation * (conv.kernel - 1 - tap);
                    let row = &conv.weights[(output * conv.kernel + tap) * conv.inputs_per_group..]
                        [..conv.inputs_per_group];

                    for (offset, &weight) in row.iter().enumerate() {
                        let source = match conv.history.as_ref() {
                            Some(history) => history.tap(first_input + offset, back, n),
                            None => &input.row(first_input + offset)[..n],
                        };

                        for (sum, &value) in acc.iter_mut().zip(source) {
                            *sum += weight * value;
                        }
                    }
                }

                if let Some(&bias) = conv.bias.get(output) {
                    acc.iter_mut().for_each(|sum| *sum += bias);
                }

                acc
            })
            .collect()
    }

    #[test]
    fn the_blocked_kernel_sums_bit_for_bit_like_the_plain_one() {
        let mut seed = 0x2545_f491u32;
        let mut random = move || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            (seed as f32 / u32::MAX as f32) * 2.0 - 1.0
        };

        for (inputs, outputs, kernel, dilation, groups) in
            [(4, 6, 3, 2, 1), (8, 8, 1, 1, 2), (3, 5, 2, 7, 1)]
        {
            let inputs_per_group = inputs / groups;
            let outputs_per_group = outputs / groups;
            let lookback = dilation * (kernel - 1);
            let mut conv = Conv {
                inputs,
                outputs,
                kernel,
                dilation,
                inputs_per_group,
                outputs_per_group,
                weights: (0..outputs * kernel * inputs_per_group)
                    .map(|_| random())
                    .collect(),
                bias: (0..outputs).map(|_| random()).collect(),
                history: (lookback > 0).then(|| History::new(inputs, lookback)),
                out: Block::new(outputs),
            };

            for n in [1, 7, 8, 33, 64, 64, 20] {
                let mut input = Block::new(inputs);

                input.data.iter_mut().for_each(|value| *value = random());

                if let Some(history) = conv.history.as_mut() {
                    history.write(&input, inputs, n);
                }

                let expected = reference(&conv, &input, n);

                conv.accumulate(&input, n);

                for (output, row) in expected.iter().enumerate() {
                    let got: Vec<u32> = conv.out.row(output)[..n]
                        .iter()
                        .map(|v| v.to_bits())
                        .collect();
                    let want: Vec<u32> = row.iter().map(|v| v.to_bits()).collect();

                    assert_eq!(got, want, "output {output}, {n} frames");
                }

                if let Some(history) = conv.history.as_mut() {
                    history.advance(n);
                }
            }
        }
    }
}
