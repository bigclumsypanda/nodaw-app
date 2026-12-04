use std::cell::Cell;

use serde_json::Value;

use crate::dsp::convolution::{Convolver, Impulse, MAX_TAPS};

use super::activation::Activation;
use super::conv::{Block, Conv, CHUNK};
use super::weights::{Config, WeightReader, MAX_CHANNELS, MAX_DILATION, MAX_LAYERS};

#[derive(Clone)]
struct ConvBlock {
    conv: Conv,
    norm: Option<(Vec<f32>, Vec<f32>)>,
    activation: Activation,
}

#[derive(Clone)]
pub(crate) struct ConvNet {
    blocks: Vec<ConvBlock>,
    head: Conv,
    prewarm: usize,
}

impl ConvNet {
    pub(crate) fn read(
        config: &Value,
        weights: &[f32],
        memory: &Cell<usize>,
    ) -> Result<Self, String> {
        let config = Config::new(config, "ConvNet")?;
        let channels = config.count("channels", MAX_CHANNELS)?;
        let dilations = config.counts("dilations", MAX_DILATION)?;
        let batchnorm = config.flag("batchnorm")?;
        let activation = Activation::parse(
            config
                .get("activation")
                .ok_or("ConvNet needs `activation`")?,
        )?;
        let groups = config.count_or("groups", 1, MAX_CHANNELS)?;
        let in_channels = config.count_or("in_channels", 1, MAX_CHANNELS)?;
        let out_channels = config.count_or("out_channels", 1, MAX_CHANNELS)?;
        let mut reader = WeightReader::new(weights, memory);

        if dilations.len() > MAX_LAYERS {
            return Err("too many ConvNet blocks".into());
        }

        let mut blocks = Vec::with_capacity(dilations.len());

        for (index, &dilation) in dilations.iter().enumerate() {
            let inputs = if index == 0 { in_channels } else { channels };
            let conv = Conv::read(
                &mut reader,
                inputs,
                channels,
                2,
                dilation,
                groups,
                !batchnorm,
            )?;
            let norm = batchnorm
                .then(|| read_batchnorm(&mut reader, channels))
                .transpose()?;
            blocks.push(ConvBlock {
                conv,
                norm,
                activation: activation.clone(),
            });
        }

        let head = Conv::read(&mut reader, channels, out_channels, 1, 1, 1, true)?;
        reader.finish()?;

        Ok(Self {
            prewarm: 1 + dilations.iter().sum::<usize>(),
            blocks,
            head,
        })
    }

    pub(crate) fn in_channels(&self) -> usize {
        self.blocks[0].conv.inputs()
    }

    pub(crate) fn output(&self) -> &Block {
        &self.head.out
    }

    pub(crate) fn prewarm_samples(&self) -> usize {
        self.prewarm
    }

    pub(crate) fn process(&mut self, input: &Block, n: usize) {
        for index in 0..self.blocks.len() {
            let (done, rest) = self.blocks.split_at_mut(index);
            let block = &mut rest[0];
            block
                .conv
                .process(done.last().map_or(input, |previous| &previous.conv.out), n);

            for row in 0..block.conv.outputs() {
                let values = &mut block.conv.out.row_mut(row)[..n];

                if let Some((scale, offset)) = block.norm.as_ref() {
                    for value in values.iter_mut() {
                        *value *= scale[row];
                        *value += offset[row];
                    }
                }

                block.activation.apply(row, values);
            }
        }

        self.head.process(
            &self.blocks.last().expect("a ConvNet has blocks").conv.out,
            n,
        );
    }

    pub(crate) fn copy_state_from(&mut self, other: &Self) {
        for (block, source) in self.blocks.iter_mut().zip(&other.blocks) {
            block.conv.copy_state_from(&source.conv);
        }
    }
}

fn read_batchnorm(
    reader: &mut WeightReader,
    channels: usize,
) -> Result<(Vec<f32>, Vec<f32>), String> {
    let mean = reader.take(channels)?;
    let variance = reader.take(channels)?;
    let weight = reader.take(channels)?;
    let bias = reader.take(channels)?;
    let epsilon = reader.one()?;
    let scale: Vec<f32> = weight
        .iter()
        .zip(variance)
        .map(|(&weight, &variance)| weight / libm::sqrtf(epsilon + variance))
        .collect();
    let offset = bias
        .iter()
        .zip(&scale)
        .zip(mean)
        .map(|((&bias, &scale), &mean)| bias - scale * mean)
        .collect();

    if scale.iter().any(|value| !value.is_finite()) {
        return Err("batchnorm variance must be positive".into());
    }

    Ok((scale, offset))
}

#[derive(Clone)]
pub(crate) struct Linear {
    convolver: Convolver,
    bias: f32,
    out: Block,
}

impl Linear {
    pub(crate) fn read(
        config: &Value,
        weights: &[f32],
        memory: &Cell<usize>,
    ) -> Result<Self, String> {
        let config = Config::new(config, "Linear")?;
        let taps = config.count("receptive_field", MAX_TAPS)?;
        let bias = config.flag("bias")?;

        if config.count_or("in_channels", 1, 1)? != 1 || config.count_or("out_channels", 1, 1)? != 1
        {
            return Err("only mono Linear models are supported".into());
        }

        if weights.len() != taps + usize::from(bias) {
            return Err(format!(
                "the Linear model needs {} weights",
                taps + usize::from(bias)
            ));
        }

        WeightReader::new(weights, memory).reserve(4 * taps + 4 * CHUNK * 4)?;

        Ok(Self {
            convolver: Convolver::new(Impulse::new(&weights[..taps])?),
            bias: weights.get(taps).copied().unwrap_or(0.0),
            out: Block::new(1),
        })
    }

    pub(crate) fn output(&self) -> &Block {
        &self.out
    }

    pub(crate) fn process(&mut self, input: &Block, n: usize) {
        let output = &mut self.out.row_mut(0)[..n];
        self.convolver.process(&input.row(0)[..n], output);
        output.iter_mut().for_each(|value| *value += self.bias);
    }

    pub(crate) fn copy_state_from(&mut self, other: &Self) {
        self.convolver.copy_state_from(&other.convolver);
    }
}
