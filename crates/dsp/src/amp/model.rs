use std::cell::Cell;

use serde_json::Value;

use super::conv::Block;
use super::convnet::{ConvNet, Linear};
use super::rate::check_rate;
use super::recurrent::Lstm;
use super::wavenet::WaveNet;
use super::weights::{MAX_LAYERS, MAX_MEMORY};
use crate::plan::INTERNAL_SAMPLE_RATE;

const EARLIEST_VERSION: (u64, u64, u64) = (0, 5, 0);
const LATEST_VERSION: (u64, u64, u64) = (0, 7, 0);
const MAX_DEPTH: usize = 6;
pub(crate) const MAX_WEIGHTS: usize = 2 << 20;
const MAX_COMPUTE: f64 = 250_000.0;
const MAX_PREWARM_WORK: f64 = 2.0e9;

#[derive(Clone)]
pub(crate) enum Model {
    WaveNet(Box<WaveNet>),
    Lstm(Lstm),
    ConvNet(ConvNet),
    Linear(Linear),
    Sequential(Vec<Model>),
}

pub(crate) struct Loaded {
    pub(crate) model: Model,
    pub(crate) sample_rate: Option<f64>,
    pub(crate) breakpoints: Vec<f32>,
    compute: usize,
}

impl Model {
    pub(crate) fn load(document: &Value, size: f32) -> Result<Loaded, String> {
        let mut weights = 0;
        let memory = Cell::new(MAX_MEMORY);
        let loaded = build(document, size, 0, &mut weights, &memory)?;

        if !(1..=2).contains(&loaded.model.in_channels())
            || !(1..=2).contains(&loaded.model.out_channels())
        {
            return Err("an amp model must take and give one or two channels".into());
        }

        let rate = loaded
            .sample_rate
            .unwrap_or(f64::from(INTERNAL_SAMPLE_RATE));
        let compute = loaded.compute as f64;

        if compute * rate / f64::from(INTERNAL_SAMPLE_RATE) > MAX_COMPUTE
            || compute * loaded.model.prewarm_samples() as f64 > MAX_PREWARM_WORK
        {
            return Err("the model is too heavy to play in real time".into());
        }

        Ok(loaded)
    }

    pub(crate) fn in_channels(&self) -> usize {
        match self {
            Self::WaveNet(model) => model.in_channels(),
            Self::Lstm(model) => model.in_channels(),
            Self::ConvNet(model) => model.in_channels(),
            Self::Linear(_) => 1,
            Self::Sequential(models) => models[0].in_channels(),
        }
    }

    pub(crate) fn out_channels(&self) -> usize {
        self.output().rows()
    }

    pub(crate) fn output(&self) -> &Block {
        match self {
            Self::WaveNet(model) => model.output(),
            Self::Lstm(model) => model.output(),
            Self::ConvNet(model) => model.output(),
            Self::Linear(model) => model.output(),
            Self::Sequential(models) => models.last().expect("a sequence has models").output(),
        }
    }

    pub(crate) fn prewarm_samples(&self) -> usize {
        match self {
            Self::WaveNet(model) => model.prewarm_samples(),
            Self::Lstm(model) => model.prewarm_samples(),
            Self::ConvNet(model) => model.prewarm_samples(),
            Self::Linear(_) => 0,
            Self::Sequential(models) => models.iter().map(Model::prewarm_samples).sum(),
        }
    }

    pub(crate) fn process(&mut self, input: &Block, n: usize) {
        match self {
            Self::WaveNet(model) => model.process(input, n),
            Self::Lstm(model) => model.process(input, n),
            Self::ConvNet(model) => model.process(input, n),
            Self::Linear(model) => model.process(input, n),
            Self::Sequential(models) => {
                for index in 0..models.len() {
                    let (done, rest) = models.split_at_mut(index);
                    rest[0].process(done.last().map_or(input, Model::output), n);
                }
            }
        }
    }

    pub(crate) fn copy_state_from(&mut self, other: &Self) {
        match (self, other) {
            (Self::WaveNet(model), Self::WaveNet(source)) => model.copy_state_from(source),
            (Self::Lstm(model), Self::Lstm(source)) => model.copy_state_from(source),
            (Self::ConvNet(model), Self::ConvNet(source)) => model.copy_state_from(source),
            (Self::Linear(model), Self::Linear(source)) => model.copy_state_from(source),
            (Self::Sequential(models), Self::Sequential(sources)) => {
                for (model, source) in models.iter_mut().zip(sources) {
                    model.copy_state_from(source);
                }
            }
            _ => {}
        }
    }
}

fn build(
    document: &Value,
    size: f32,
    depth: usize,
    weights_seen: &mut usize,
    memory: &Cell<usize>,
) -> Result<Loaded, String> {
    if depth > MAX_DEPTH {
        return Err("models are nested too deeply".into());
    }

    let object = document
        .as_object()
        .ok_or("a model must be a JSON object")?;
    let version = object
        .get("version")
        .and_then(Value::as_str)
        .ok_or("the model has no `version`")?;
    check_version(version)?;
    let architecture = object
        .get("architecture")
        .and_then(Value::as_str)
        .ok_or("the model has no `architecture`")?;
    let config = object.get("config").ok_or("the model has no `config`")?;
    let weights = read_weights(
        object.get("weights").ok_or("the model has no `weights`")?,
        weights_seen,
    )?;
    let declared_rate = object
        .get("sample_rate")
        .and_then(Value::as_f64)
        .filter(|rate| *rate > 0.0);

    if let Some(rate) = declared_rate {
        check_rate(rate)?;
    }

    let own = if architecture == "Linear" {
        0
    } else {
        weights.len()
    };
    let mut breakpoints = Vec::new();
    let mut compute = own;
    let (model, inner_rate) = match architecture {
        "WaveNet" => {
            let condition = config
                .get("condition_dsp")
                .filter(|value| !value.is_null())
                .map(|value| build(value, 1.0, depth + 1, weights_seen, memory))
                .transpose()?;
            let rate = condition.as_ref().and_then(|loaded| loaded.sample_rate);
            compute += condition.as_ref().map_or(0, |loaded| loaded.compute);

            if let (Some(own), Some(inner)) = (declared_rate, rate) {
                if own != inner {
                    return Err("the conditioning model runs at another sample rate".into());
                }
            }

            let wavenet = WaveNet::read(
                config,
                &weights,
                condition.map(|loaded| loaded.model),
                memory,
            )?;
            (Model::WaveNet(Box::new(wavenet)), None)
        }
        "LSTM" => (
            Model::Lstm(Lstm::read(config, &weights, declared_rate, memory)?),
            None,
        ),
        "ConvNet" => (
            Model::ConvNet(ConvNet::read(config, &weights, memory)?),
            None,
        ),
        "Linear" => (Model::Linear(Linear::read(config, &weights, memory)?), None),
        "Sequential" => {
            if !weights.is_empty() {
                return Err("a Sequential model carries its weights in its stages".into());
            }

            let stages = config
                .get("models")
                .and_then(Value::as_array)
                .filter(|stages| !stages.is_empty() && stages.len() <= MAX_LAYERS)
                .ok_or("Sequential needs a list of models")?;
            let mut models: Vec<Model> = Vec::with_capacity(stages.len());
            let mut rate = None;

            for stage in stages {
                let loaded = build(stage, 1.0, depth + 1, weights_seen, memory)?;

                if models
                    .last()
                    .is_some_and(|previous| previous.out_channels() != loaded.model.in_channels())
                {
                    return Err("Sequential stages do not connect".into());
                }

                rate = merge_rate(rate, loaded.sample_rate)?;
                compute += loaded.compute;
                models.push(loaded.model);
            }

            (Model::Sequential(models), rate)
        }
        "SlimmableContainer" => {
            let submodels = config
                .get("submodels")
                .and_then(Value::as_array)
                .filter(|submodels| !submodels.is_empty() && submodels.len() <= MAX_LAYERS)
                .ok_or("SlimmableContainer needs `submodels`")?;
            let mut previous = f64::NEG_INFINITY;
            let mut chosen = None;
            let mut last = None;
            let mut rate = None;

            for submodel in submodels {
                let max = submodel
                    .get("max_value")
                    .and_then(Value::as_f64)
                    .filter(|max| max.is_finite())
                    .ok_or("submodel without `max_value`")?;

                if max <= previous {
                    return Err("submodels must be sorted by max_value".into());
                }

                previous = max;
                breakpoints.push(max as f32);
                let loaded = build(
                    submodel.get("model").ok_or("submodel without `model`")?,
                    size,
                    depth + 1,
                    weights_seen,
                    memory,
                )?;
                rate = merge_rate(rate, loaded.sample_rate)?;

                if chosen.is_none() && f64::from(size) < max {
                    chosen = Some(loaded);
                } else {
                    last = Some(loaded);
                }
            }

            if previous < 1.0 {
                return Err("the last submodel's max_value must be at least 1".into());
            }

            breakpoints.pop();
            let chosen = chosen
                .or(last)
                .ok_or("SlimmableContainer needs `submodels`")?;
            compute += chosen.compute;
            (chosen.model, rate)
        }
        other => return Err(format!("unknown architecture `{other}`")),
    };

    Ok(Loaded {
        model,
        sample_rate: merge_rate(declared_rate, inner_rate)?,
        breakpoints,
        compute,
    })
}

fn merge_rate(first: Option<f64>, second: Option<f64>) -> Result<Option<f64>, String> {
    match (first, second) {
        (Some(first), Some(second)) if first != second => {
            Err("parts of the model run at different sample rates".into())
        }
        (first, second) => Ok(first.or(second)),
    }
}

fn read_weights(value: &Value, seen: &mut usize) -> Result<Vec<f32>, String> {
    let list = value.as_array().ok_or("`weights` must be a list")?;
    *seen += list.len();

    if *seen > MAX_WEIGHTS {
        return Err(format!("the model carries more than {MAX_WEIGHTS} weights"));
    }

    list.iter()
        .map(|weight| {
            weight
                .as_f64()
                .map(|weight| weight as f32)
                .filter(|weight| weight.is_finite())
        })
        .collect::<Option<Vec<f32>>>()
        .ok_or_else(|| "every weight must be a finite number".to_string())
}

fn check_version(version: &str) -> Result<(), String> {
    let parts: Vec<u64> = version
        .split('.')
        .map(|part| {
            part.parse::<u64>()
                .ok()
                .filter(|_| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
        })
        .collect::<Option<Vec<u64>>>()
        .filter(|parts| parts.len() == 3)
        .ok_or_else(|| format!("`{version}` is not a model file version"))?;
    let parsed = (parts[0], parts[1], parts[2]);

    if parsed < EARLIEST_VERSION {
        return Err(format!(
            "model file version {version} is older than {}.{}.{}",
            EARLIEST_VERSION.0, EARLIEST_VERSION.1, EARLIEST_VERSION.2
        ));
    }

    if (parsed.0, parsed.1) > (LATEST_VERSION.0, LATEST_VERSION.1) {
        return Err(format!(
            "model file version {version} is newer than this NoDAW reads ({}.{}.x)",
            LATEST_VERSION.0, LATEST_VERSION.1
        ));
    }

    Ok(())
}
