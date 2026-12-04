use serde_json::Value;

use super::super::activation::Activation;
use super::super::conv::{Block, Conv, Film, CHUNK};
use super::super::weights::{Config, WeightReader, MAX_CHANNELS};

#[derive(Clone)]
enum Gating {
    None,
    Gated(Activation),
    Blended(Activation),
}

#[derive(Clone, Copy)]
pub(super) struct FilmSpec {
    shift: bool,
    groups: usize,
}

impl FilmSpec {
    pub(super) fn parse(config: &Config, key: &str) -> Result<Option<Self>, String> {
        let Some(value) = config.get(key) else {
            return Ok(None);
        };

        if value == &Value::Bool(false) {
            return Ok(None);
        }

        let film = Config::new(value, "FiLM")?;

        if !film.flag_or("active", true)? {
            return Ok(None);
        }

        Ok(Some(Self {
            shift: film.flag_or("shift", true)?,
            groups: film.count_or("groups", 1, MAX_CHANNELS)?,
        }))
    }
}

pub(super) const FILM_KEYS: [&str; 8] = [
    "conv_pre_film",
    "conv_post_film",
    "input_mixin_pre_film",
    "input_mixin_post_film",
    "activation_pre_film",
    "activation_post_film",
    "layer1x1_post_film",
    "head1x1_post_film",
];

pub(super) struct LayerSpec<'a> {
    pub(super) condition: usize,
    pub(super) channels: usize,
    pub(super) bottleneck: usize,
    pub(super) kernel: usize,
    pub(super) dilation: usize,
    pub(super) activation: Activation,
    pub(super) gating: &'a str,
    pub(super) secondary: Activation,
    pub(super) groups_input: usize,
    pub(super) groups_mixin: usize,
    pub(super) layer1x1: Option<usize>,
    pub(super) head1x1: Option<(usize, usize)>,
    pub(super) films: [Option<FilmSpec>; 8],
}

#[derive(Clone)]
pub(super) struct Layer {
    conv: Conv,
    mixin: Conv,
    activation: Activation,
    gating: Gating,
    bottleneck: usize,
    channels: usize,
    layer1x1: Option<Conv>,
    head1x1: Option<Conv>,
    films: [Option<Film>; 8],
    blend: Vec<f32>,
    pub(super) next: Block,
}

impl Layer {
    pub(super) fn read(spec: LayerSpec, reader: &mut WeightReader) -> Result<Self, String> {
        let gating = match spec.gating {
            "none" => Gating::None,
            "gated" => Gating::Gated(spec.secondary),
            "blended" => Gating::Blended(spec.secondary),
            other => return Err(format!("unknown gating mode `{other}`")),
        };
        let z = if matches!(gating, Gating::None) {
            spec.bottleneck
        } else {
            2 * spec.bottleneck
        };

        if spec.layer1x1.is_none() && spec.bottleneck != spec.channels {
            return Err("a layer without its 1×1 needs bottleneck equal to channels".into());
        }

        if spec.layer1x1.is_none() && spec.films[6].is_some() {
            return Err("layer1x1_post_film needs an active layer1x1".into());
        }

        if spec.head1x1.is_none() && spec.films[7].is_some() {
            return Err("head1x1_post_film needs an active head1x1".into());
        }

        reader.reserve(spec.channels * CHUNK + CHUNK)?;
        let conv = Conv::read(
            reader,
            spec.channels,
            z,
            spec.kernel,
            spec.dilation,
            spec.groups_input,
            true,
        )?;
        let mixin = Conv::read(reader, spec.condition, z, 1, 1, spec.groups_mixin, false)?;
        let layer1x1 = spec
            .layer1x1
            .map(|groups| Conv::read(reader, spec.bottleneck, spec.channels, 1, 1, groups, true))
            .transpose()?;
        let head1x1 = spec
            .head1x1
            .map(|(outputs, groups)| {
                Conv::read(reader, spec.bottleneck, outputs, 1, 1, groups, true)
            })
            .transpose()?;
        let head_out = spec.head1x1.map_or(spec.channels, |(outputs, _)| outputs);
        let dims = [
            spec.channels,
            z,
            spec.condition,
            z,
            z,
            spec.bottleneck,
            spec.channels,
            head_out,
        ];
        let mut films: [Option<Film>; 8] = Default::default();

        for (index, film) in spec.films.iter().enumerate() {
            if let Some(film) = film {
                films[index] = Some(Film::read(
                    reader,
                    spec.condition,
                    dims[index],
                    film.shift,
                    film.groups,
                )?);
            }
        }

        Ok(Self {
            conv,
            mixin,
            activation: spec.activation,
            gating,
            bottleneck: spec.bottleneck,
            channels: spec.channels,
            layer1x1,
            head1x1,
            films,
            blend: vec![0.0; CHUNK],
            next: Block::new(spec.channels),
        })
    }

    pub(super) fn receptive_field(&self) -> usize {
        self.conv.receptive_field()
    }

    pub(super) fn head_out(&self) -> &Block {
        self.head1x1
            .as_ref()
            .map_or(&self.conv.out, |head| &head.out)
    }

    pub(super) fn process(&mut self, input: &Block, condition: &Block, n: usize) {
        let [conv_pre, conv_post, mixin_pre, mixin_post, activation_pre, activation_post, layer_post, head_post] =
            &mut self.films;

        match conv_pre {
            Some(film) => {
                film.apply_to(input, condition, n);
                self.conv.process(&film.out, n);
            }
            None => self.conv.process(input, n),
        }

        if let Some(film) = conv_post {
            film.apply(&mut self.conv.out, condition, n);
        }

        match mixin_pre {
            Some(film) => {
                film.apply_to(condition, condition, n);
                self.mixin.process(&film.out, n);
            }
            None => self.mixin.process(condition, n),
        }

        if let Some(film) = mixin_post {
            film.apply(&mut self.mixin.out, condition, n);
        }

        for row in 0..self.conv.outputs() {
            let mix = &self.mixin.out.row(row)[..n];

            for (z, &mix) in self.conv.out.row_mut(row)[..n].iter_mut().zip(mix) {
                *z += mix;
            }
        }

        if let Some(film) = activation_pre {
            film.apply(&mut self.conv.out, condition, n);
        }

        activate(
            &self.activation,
            &self.gating,
            self.bottleneck,
            &mut self.conv.out,
            &mut self.blend,
            n,
        );

        if let Some(film) = activation_post {
            film.apply(&mut self.conv.out, condition, n);
        }

        if let Some(layer1x1) = self.layer1x1.as_mut() {
            layer1x1.process(&self.conv.out, n);

            if let Some(film) = layer_post {
                film.apply(&mut layer1x1.out, condition, n);
            }
        }

        if let Some(head1x1) = self.head1x1.as_mut() {
            head1x1.process(&self.conv.out, n);

            if let Some(film) = head_post {
                film.apply(&mut head1x1.out, condition, n);
            }
        }

        for row in 0..self.channels {
            let next = &mut self.next.row_mut(row)[..n];
            next.copy_from_slice(&input.row(row)[..n]);

            if let Some(layer1x1) = self.layer1x1.as_ref() {
                for (value, &residual) in next.iter_mut().zip(&layer1x1.out.row(row)[..n]) {
                    *value += residual;
                }
            }
        }
    }

    pub(super) fn copy_state_from(&mut self, other: &Self) {
        self.conv.copy_state_from(&other.conv);
    }
}

fn activate(
    activation: &Activation,
    gating: &Gating,
    bottleneck: usize,
    z: &mut Block,
    blend: &mut [f32],
    n: usize,
) {
    for channel in 0..bottleneck {
        match gating {
            Gating::None => activation.apply(channel, &mut z.row_mut(channel)[..n]),
            Gating::Gated(secondary) => {
                let (top, bottom) = z.row_pair_mut(channel, channel + bottleneck);
                activation.apply(channel, &mut top[..n]);
                secondary.apply(channel, &mut bottom[..n]);

                for (value, &gate) in top[..n].iter_mut().zip(&bottom[..n]) {
                    *value *= gate;
                }
            }
            Gating::Blended(secondary) => {
                let (top, bottom) = z.row_pair_mut(channel, channel + bottleneck);
                let pre = &mut blend[..n];
                pre.copy_from_slice(&top[..n]);
                activation.apply(channel, &mut top[..n]);
                secondary.apply(channel, &mut bottom[..n]);

                for ((value, &alpha), &pre) in top[..n].iter_mut().zip(&bottom[..n]).zip(pre.iter())
                {
                    *value = alpha * *value + (1.0 - alpha) * pre;
                }
            }
        }
    }
}
