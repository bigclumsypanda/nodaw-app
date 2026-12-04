mod layer;

use std::cell::Cell;

use serde_json::Value;

use super::activation::Activation;
use super::conv::{Block, Conv, CHUNK};
use super::model::Model;
use super::weights::{Config, WeightReader, MAX_CHANNELS, MAX_DILATION, MAX_KERNEL, MAX_LAYERS};
use layer::{FilmSpec, Layer, LayerSpec, FILM_KEYS};

#[derive(Clone)]
struct LayerArray {
    rechannel: Conv,
    layers: Vec<Layer>,
    head_rechannel: Conv,
    heads: Block,
    head_rows: usize,
}

impl LayerArray {
    fn process(&mut self, input: &Block, condition: &Block, previous: Option<&Block>, n: usize) {
        match previous {
            Some(previous) => self.heads.copy_rows(previous, self.head_rows, n),
            None => (0..self.head_rows).for_each(|row| self.heads.row_mut(row)[..n].fill(0.0)),
        }

        self.rechannel.process(input, n);

        for index in 0..self.layers.len() {
            let (done, rest) = self.layers.split_at_mut(index);
            let layer = &mut rest[0];
            layer.process(
                done.last().map_or(&self.rechannel.out, |last| &last.next),
                condition,
                n,
            );

            for row in 0..self.head_rows {
                let source = &layer.head_out().row(row)[..n];

                for (sum, &value) in self.heads.row_mut(row)[..n].iter_mut().zip(source) {
                    *sum += value;
                }
            }
        }

        self.head_rechannel.process(&self.heads, n);
    }

    fn output(&self) -> &Block {
        &self.layers.last().expect("arrays have layers").next
    }

    fn receptive_field(&self) -> usize {
        self.layers
            .iter()
            .map(Layer::receptive_field)
            .sum::<usize>()
            + self.head_rechannel.receptive_field()
    }
}

#[derive(Clone)]
struct PostHead {
    activations: Vec<Activation>,
    convs: Vec<Conv>,
    scratch: Block,
}

impl PostHead {
    fn process(&mut self, input: &Block, scale: f32, n: usize) {
        for row in 0..self.scratch.rows() {
            for (value, &head) in self.scratch.row_mut(row)[..n]
                .iter_mut()
                .zip(&input.row(row)[..n])
            {
                *value = scale * head;
            }
        }

        for index in 0..self.convs.len() {
            let (done, rest) = self.convs.split_at_mut(index);

            match done.last_mut() {
                Some(previous) => {
                    for row in 0..previous.outputs() {
                        self.activations[index].apply(row, &mut previous.out.row_mut(row)[..n]);
                    }

                    rest[0].process(&previous.out, n);
                }
                None => {
                    for row in 0..self.scratch.rows() {
                        self.activations[index].apply(row, &mut self.scratch.row_mut(row)[..n]);
                    }

                    rest[0].process(&self.scratch, n);
                }
            }
        }
    }
}

#[derive(Clone)]
pub(crate) struct WaveNet {
    in_channels: usize,
    condition: Option<Box<Model>>,
    arrays: Vec<LayerArray>,
    head: Option<PostHead>,
    head_scale: f32,
    out: Block,
}

impl WaveNet {
    pub(crate) fn read(
        config: &Value,
        weights: &[f32],
        condition: Option<Model>,
        memory: &Cell<usize>,
    ) -> Result<Self, String> {
        let config = Config::new(config, "WaveNet")?;
        let in_channels = config.count_or("in_channels", 1, MAX_CHANNELS)?;
        let condition_rows = condition.as_ref().map_or(in_channels, Model::out_channels);

        if condition
            .as_ref()
            .is_some_and(|model| model.in_channels() != in_channels)
        {
            return Err(
                "the conditioning model takes another channel count than the WaveNet".into(),
            );
        }

        let arrays_config = config
            .get("layers")
            .and_then(Value::as_array)
            .filter(|arrays| !arrays.is_empty() && arrays.len() <= MAX_LAYERS)
            .ok_or("WaveNet needs 1.. layer arrays in `layers`")?;
        let mut reader = WeightReader::new(weights, memory);
        let mut arrays: Vec<LayerArray> = Vec::with_capacity(arrays_config.len());
        let mut head_size = 0;

        for (index, array) in arrays_config.iter().enumerate() {
            let (array, size) = read_array(
                &Config::new(array, "layer array")?,
                &mut reader,
                condition_rows,
            )
            .map_err(|error| format!("layer array {index}: {error}"))?;
            let input = array.rechannel.inputs();

            match arrays.last() {
                None if input != in_channels => {
                    return Err("the first layer array must take the model input".into())
                }
                Some(previous)
                    if input != previous.output().rows() || array.head_rows != head_size =>
                {
                    return Err(format!(
                        "layer array {index} does not continue the previous one"
                    ));
                }
                _ => {}
            }

            head_size = size;
            arrays.push(array);
        }

        let head = config
            .get("head")
            .map(|head| read_post_head(head, head_size, &mut reader))
            .transpose()?;
        let out_rows = head
            .as_ref()
            .map_or(head_size, |head| head.convs.last().map_or(0, Conv::outputs));
        reader.reserve(out_rows * CHUNK)?;
        let head_scale = reader.one()?;
        reader.finish()?;

        Ok(Self {
            in_channels,
            condition: condition.map(Box::new),
            arrays,
            head,
            head_scale,
            out: Block::new(out_rows),
        })
    }

    pub(crate) fn in_channels(&self) -> usize {
        self.in_channels
    }

    pub(crate) fn output(&self) -> &Block {
        &self.out
    }

    pub(crate) fn prewarm_samples(&self) -> usize {
        self.condition
            .as_ref()
            .map_or(1, |model| model.prewarm_samples())
            + self
                .arrays
                .iter()
                .map(LayerArray::receptive_field)
                .sum::<usize>()
            + self
                .head
                .as_ref()
                .map_or(0, |head| head.convs.iter().map(Conv::receptive_field).sum())
    }

    pub(crate) fn process(&mut self, input: &Block, n: usize) {
        let condition = match self.condition.as_mut() {
            Some(model) => {
                model.process(input, n);
                model.output()
            }
            None => input,
        };

        for index in 0..self.arrays.len() {
            let (done, rest) = self.arrays.split_at_mut(index);

            match done.last() {
                Some(previous) => rest[0].process(
                    previous.output(),
                    condition,
                    Some(&previous.head_rechannel.out),
                    n,
                ),
                None => rest[0].process(input, condition, None, n),
            }
        }

        let last = &self
            .arrays
            .last()
            .expect("a WaveNet has arrays")
            .head_rechannel
            .out;

        match self.head.as_mut() {
            Some(head) => {
                head.process(last, self.head_scale, n);
                self.out.copy_rows(
                    &head.convs.last().expect("a head has convolutions").out,
                    self.out.rows(),
                    n,
                );
            }
            None => {
                for row in 0..self.out.rows() {
                    for (value, &head) in self.out.row_mut(row)[..n]
                        .iter_mut()
                        .zip(&last.row(row)[..n])
                    {
                        *value = self.head_scale * head;
                    }
                }
            }
        }
    }

    pub(crate) fn copy_state_from(&mut self, other: &Self) {
        if let (Some(model), Some(source)) = (self.condition.as_mut(), other.condition.as_ref()) {
            model.copy_state_from(source);
        }

        for (array, source) in self.arrays.iter_mut().zip(&other.arrays) {
            for (layer, source) in array.layers.iter_mut().zip(&source.layers) {
                layer.copy_state_from(source);
            }

            array.head_rechannel.copy_state_from(&source.head_rechannel);
        }

        if let (Some(head), Some(source)) = (self.head.as_mut(), other.head.as_ref()) {
            for (conv, source) in head.convs.iter_mut().zip(&source.convs) {
                conv.copy_state_from(source);
            }
        }
    }
}

fn read_array(
    config: &Config,
    reader: &mut WeightReader,
    condition_rows: usize,
) -> Result<(LayerArray, usize), String> {
    if let Some(slimmable) = config.get("slimmable") {
        let method = slimmable
            .get("method")
            .and_then(Value::as_str)
            .unwrap_or("");

        if !method.is_empty() && method != "slice_channels_uniform" {
            return Err(format!("unsupported slimmable method `{method}`"));
        }
    }

    let input_size = config.count("input_size", MAX_CHANNELS)?;
    let condition = config.count("condition_size", MAX_CHANNELS)?;
    let channels = config.count("channels", MAX_CHANNELS)?;
    let bottleneck = config.count_or("bottleneck", channels, MAX_CHANNELS)?;
    let dilations = config.counts("dilations", MAX_DILATION)?;
    let layers = dilations.len();

    if condition != condition_rows {
        return Err(format!(
            "condition_size {condition} does not match the {condition_rows} conditioning channels"
        ));
    }

    let kernels = match (config.get("kernel_size"), config.has("kernel_sizes")) {
        (Some(_), true) => return Err("give kernel_size or kernel_sizes, not both".into()),
        (Some(_), false) => vec![config.count("kernel_size", MAX_KERNEL)?; layers],
        (None, true) => config.counts("kernel_sizes", MAX_KERNEL)?,
        (None, false) => return Err("kernel_size or kernel_sizes is required".into()),
    };

    if kernels.len() != layers {
        return Err("kernel_sizes must list one size per dilation".into());
    }

    let activations = per_layer_activations(config, layers)?;
    let gatings = per_layer_gating(config, layers)?;
    let layer1x1 = match config.get("layer1x1") {
        Some(value) => {
            let layer1x1 = Config::new(value, "layer1x1")?;
            layer1x1
                .flag("active")?
                .then(|| layer1x1.count("groups", MAX_CHANNELS))
                .transpose()?
        }
        None => Some(1),
    };
    let head1x1 = match config.get("head1x1") {
        Some(value) => {
            let head1x1 = Config::new(value, "head1x1")?;

            if head1x1.flag("active")? {
                Some((
                    head1x1.count("out_channels", MAX_CHANNELS)?,
                    head1x1.count("groups", MAX_CHANNELS)?,
                ))
            } else {
                None
            }
        }
        None => None,
    };
    let mut films = [None; 8];

    for (film, key) in films.iter_mut().zip(FILM_KEYS) {
        *film = FilmSpec::parse(config, key)?;
    }

    let (head_size, head_kernel, head_bias, head_dilation) = match config.get("head") {
        Some(value) => {
            let head = Config::new(value, "head")?;
            (
                head.count("out_channels", MAX_CHANNELS)?,
                head.count("kernel_size", MAX_KERNEL)?,
                head.flag("bias")?,
                head.count_or("head_dilation", 1, MAX_DILATION)?,
            )
        }
        None if config.has("head_size") => (
            config.count("head_size", MAX_CHANNELS)?,
            1,
            config.flag("head_bias")?,
            1,
        ),
        None => return Err("a layer array needs `head` or `head_size`".into()),
    };
    let groups_input = config.count_or("groups_input", 1, MAX_CHANNELS)?;
    let groups_mixin = config.count_or("groups_input_mixin", 1, MAX_CHANNELS)?;
    let rechannel = Conv::read(reader, input_size, channels, 1, 1, 1, false)?;
    let mut built = Vec::with_capacity(layers);

    for (index, ((dilation, kernel), (activation, (gating, secondary)))) in dilations
        .iter()
        .zip(&kernels)
        .zip(activations.into_iter().zip(gatings))
        .enumerate()
    {
        let spec = LayerSpec {
            condition,
            channels,
            bottleneck,
            kernel: *kernel,
            dilation: *dilation,
            activation,
            gating: &gating,
            secondary,
            groups_input,
            groups_mixin,
            layer1x1,
            head1x1,
            films,
        };
        built.push(Layer::read(spec, reader).map_err(|error| format!("layer {index}: {error}"))?);
    }

    let head_rows = head1x1.map_or(bottleneck, |(outputs, _)| outputs);
    reader.reserve(head_rows * CHUNK)?;
    let head_rechannel = Conv::read(
        reader,
        head_rows,
        head_size,
        head_kernel,
        head_dilation,
        1,
        head_bias,
    )?;

    Ok((
        LayerArray {
            rechannel,
            layers: built,
            head_rechannel,
            heads: Block::new(head_rows),
            head_rows,
        },
        head_size,
    ))
}

fn per_layer_activations(config: &Config, layers: usize) -> Result<Vec<Activation>, String> {
    match config.get("activation") {
        Some(Value::Array(list)) if list.len() == layers => {
            list.iter().map(Activation::parse).collect()
        }
        Some(Value::Array(_)) => Err("activation must list one entry per dilation".into()),
        Some(single) => Ok(vec![Activation::parse(single)?; layers]),
        None => Err("a layer array needs `activation`".into()),
    }
}

fn per_layer_gating(config: &Config, layers: usize) -> Result<Vec<(String, Activation)>, String> {
    let secondary = config.get("secondary_activation");
    let secondary_for = |index: usize| -> Result<Activation, String> {
        match secondary {
            Some(Value::Array(list)) => list
                .get(index)
                .ok_or_else(|| "secondary_activation must list one entry per dilation".to_string())
                .and_then(Activation::parse),
            Some(single) => Activation::parse(single),
            None => Ok(Activation::Sigmoid),
        }
    };

    match config.get("gating_mode") {
        Some(Value::Array(_)) if matches!(secondary, Some(Value::Array(list)) if list.len() != layers) => {
            Err("secondary_activation must list one entry per dilation".into())
        }
        Some(Value::Array(modes)) if modes.len() == layers => modes
            .iter()
            .enumerate()
            .map(|(index, mode)| {
                let mode = mode
                    .as_str()
                    .ok_or("gating_mode entries must be names")?
                    .to_string();
                let secondary = if mode == "none" {
                    Activation::Sigmoid
                } else {
                    secondary_for(index)?
                };
                Ok((mode, secondary))
            })
            .collect(),
        Some(Value::Array(_)) => Err("gating_mode must list one entry per dilation".into()),
        Some(Value::String(mode)) => {
            let secondary = match secondary {
                Some(value) if mode != "none" => Activation::parse(value)?,
                _ => Activation::Sigmoid,
            };
            Ok(vec![(mode.clone(), secondary); layers])
        }
        Some(_) => Err("gating_mode must be a name or a list".into()),
        None => {
            let gated = config.flag_or("gated", false)?;
            Ok(vec![
                (
                    if gated { "gated" } else { "none" }.to_string(),
                    Activation::Sigmoid
                );
                layers
            ])
        }
    }
}

fn read_post_head(
    value: &Value,
    input: usize,
    reader: &mut WeightReader,
) -> Result<PostHead, String> {
    let config = Config::new(value, "head")?;

    if config.has("in_channels") && config.count("in_channels", MAX_CHANNELS)? != input {
        return Err("head.in_channels must equal the last head_size".into());
    }

    let channels = config.count("channels", MAX_CHANNELS)?;
    let out_channels = config.count("out_channels", MAX_CHANNELS)?;
    let kernels = config.counts("kernel_sizes", MAX_KERNEL)?;
    let activation = Activation::parse(config.get("activation").ok_or("head needs `activation`")?)?;
    reader.reserve(input * CHUNK)?;
    let mut convs = Vec::with_capacity(kernels.len());
    let mut inputs = input;

    for (index, kernel) in kernels.iter().enumerate() {
        let outputs = if index + 1 == kernels.len() {
            out_channels
        } else {
            channels
        };
        convs.push(Conv::read(reader, inputs, outputs, *kernel, 1, 1, true)?);
        inputs = outputs;
    }

    Ok(PostHead {
        activations: vec![activation; convs.len()],
        convs,
        scratch: Block::new(input),
    })
}
