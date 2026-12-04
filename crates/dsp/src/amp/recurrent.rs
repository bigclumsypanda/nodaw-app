use serde_json::Value;

use super::activation::{fast_sigmoid, fast_tanh};
use super::conv::{Block, CHUNK};
use super::weights::{Config, WeightReader, MAX_CHANNELS};

const MAX_LSTM_LAYERS: usize = 8;
const MAX_HIDDEN: usize = 512;

#[derive(Clone)]
struct Cell {
    inputs: usize,
    hidden: usize,
    weights: Vec<f32>,
    bias: Vec<f32>,
    xh: Vec<f32>,
    cell: Vec<f32>,
    gates: Vec<f32>,
}

impl Cell {
    fn read(reader: &mut WeightReader, inputs: usize, hidden: usize) -> Result<Self, String> {
        let weights = reader.take(4 * hidden * (inputs + hidden))?.to_vec();
        let bias = reader.take(4 * hidden)?.to_vec();
        let mut xh = vec![0.0; inputs + hidden];
        xh[inputs..].copy_from_slice(reader.take(hidden)?);
        let cell = reader.take(hidden)?.to_vec();

        Ok(Self {
            inputs,
            hidden,
            weights,
            bias,
            xh,
            cell,
            gates: vec![0.0; 4 * hidden],
        })
    }

    fn hidden_state(&self) -> &[f32] {
        &self.xh[self.inputs..]
    }

    fn step(&mut self, input: &[f32]) {
        let hidden = self.hidden;
        let width = self.inputs + hidden;
        self.xh[..self.inputs].copy_from_slice(input);

        for (gate, (row, &bias)) in self
            .gates
            .iter_mut()
            .zip(self.weights.chunks_exact(width).zip(&self.bias))
        {
            let mut sum = 0.0;

            for (&weight, &value) in row.iter().zip(&self.xh) {
                sum += weight * value;
            }

            *gate = sum + bias;
        }

        for index in 0..hidden {
            self.cell[index] = fast_sigmoid(self.gates[index + hidden]) * self.cell[index]
                + fast_sigmoid(self.gates[index]) * fast_tanh(self.gates[index + 2 * hidden]);
        }

        for index in 0..hidden {
            self.xh[self.inputs + index] =
                fast_sigmoid(self.gates[index + 3 * hidden]) * fast_tanh(self.cell[index]);
        }
    }
}

#[derive(Clone)]
pub(crate) struct Lstm {
    cells: Vec<Cell>,
    head_weights: Vec<f32>,
    head_bias: Vec<f32>,
    input: Vec<f32>,
    out: Block,
    prewarm: usize,
}

impl Lstm {
    pub(crate) fn read(
        config: &Value,
        weights: &[f32],
        sample_rate: Option<f64>,
        memory: &std::cell::Cell<usize>,
    ) -> Result<Self, String> {
        let config = Config::new(config, "LSTM")?;
        let layers = config.count("num_layers", MAX_LSTM_LAYERS)?;
        let inputs = config.count("input_size", MAX_CHANNELS)?;
        let hidden = config.count("hidden_size", MAX_HIDDEN)?;
        let in_channels = config.count_or("in_channels", 1, MAX_CHANNELS)?;
        let outputs = config.count_or("out_channels", 1, MAX_CHANNELS)?;

        if inputs != in_channels {
            return Err("LSTM input_size must equal its input channels".into());
        }

        let mut reader = WeightReader::new(weights, memory);
        reader.reserve(layers * (inputs + 7 * hidden) + CHUNK * outputs)?;
        let cells = (0..layers)
            .map(|layer| {
                Cell::read(
                    &mut reader,
                    if layer == 0 { inputs } else { hidden },
                    hidden,
                )
            })
            .collect::<Result<Vec<_>, _>>()?;
        let head_weights = reader.take(outputs * hidden)?.to_vec();
        let head_bias = reader.take(outputs)?.to_vec();
        reader.finish()?;
        let prewarm = sample_rate.map_or(1, |rate| ((0.5 * rate) as usize).max(1));

        Ok(Self {
            cells,
            head_weights,
            head_bias,
            input: vec![0.0; inputs],
            out: Block::new(outputs),
            prewarm,
        })
    }

    pub(crate) fn in_channels(&self) -> usize {
        self.input.len()
    }

    pub(crate) fn output(&self) -> &Block {
        &self.out
    }

    pub(crate) fn prewarm_samples(&self) -> usize {
        self.prewarm
    }

    pub(crate) fn process(&mut self, input: &Block, n: usize) {
        let hidden = self.cells[0].hidden;

        for frame in 0..n {
            for (channel, value) in self.input.iter_mut().enumerate() {
                *value = input.row(channel)[frame];
            }

            for index in 0..self.cells.len() {
                let (done, rest) = self.cells.split_at_mut(index);
                rest[0].step(done.last().map_or(&self.input[..], Cell::hidden_state));
            }

            let state = self.cells.last().expect("an LSTM has cells").hidden_state();

            for (output, (row, &bias)) in self
                .head_weights
                .chunks_exact(hidden)
                .zip(&self.head_bias)
                .enumerate()
            {
                let mut sum = 0.0;

                for (&weight, &value) in row.iter().zip(state) {
                    sum += weight * value;
                }

                self.out.row_mut(output)[frame] = sum + bias;
            }
        }
    }

    pub(crate) fn copy_state_from(&mut self, other: &Self) {
        for (cell, source) in self.cells.iter_mut().zip(&other.cells) {
            cell.xh.copy_from_slice(&source.xh);
            cell.cell.copy_from_slice(&source.cell);
        }
    }
}
