// Port of NeuralAmpModelerCore `activations.h`; every curve uses `libm` so native and wasm stay bit-identical.

use serde_json::Value;

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Activation {
    Tanh,
    Hardtanh,
    ReLU,
    LeakyReLU(f32),
    PReLU(Vec<f32>),
    Sigmoid,
    SiLU,
    Hardswish,
    LeakyHardtanh {
        min: f32,
        max: f32,
        min_slope: f32,
        max_slope: f32,
    },
    Softsign,
}

impl Activation {
    pub(crate) fn parse(value: &Value) -> Result<Self, String> {
        let (name, object) = match value {
            Value::String(name) => (name.as_str(), None),
            Value::Object(object) => (
                object
                    .get("type")
                    .and_then(Value::as_str)
                    .ok_or("activation object without `type`")?,
                Some(object),
            ),
            _ => return Err("activation must be a name or an object".into()),
        };
        let number = |key: &str, default: f32| -> Result<f32, String> {
            match object.and_then(|object| object.get(key)) {
                None => Ok(default),
                Some(value) => value
                    .as_f64()
                    .map(|value| value as f32)
                    .filter(|value| value.is_finite())
                    .ok_or_else(|| format!("activation `{key}` must be a finite number")),
            }
        };

        Ok(match name {
            "Tanh" | "Fasttanh" => Self::Tanh,
            "Hardtanh" => Self::Hardtanh,
            "ReLU" => Self::ReLU,
            "LeakyReLU" => Self::LeakyReLU(number("negative_slope", 0.01)?),
            "PReLU" => {
                let slopes = object
                    .and_then(|object| object.get("negative_slopes"))
                    .and_then(Value::as_array)
                    .map(|slopes| {
                        slopes
                            .iter()
                            .map(|slope| {
                                slope
                                    .as_f64()
                                    .map(|slope| slope as f32)
                                    .filter(|slope| slope.is_finite())
                            })
                            .collect::<Option<Vec<f32>>>()
                            .ok_or("PReLU negative_slopes must be finite numbers")
                    })
                    .transpose()?
                    .map_or_else(
                        || number("negative_slope", 0.01).map(|slope| vec![slope]),
                        Ok,
                    )?;

                if slopes.is_empty() {
                    return Err("PReLU needs at least one slope".into());
                }

                Self::PReLU(slopes)
            }
            "Sigmoid" => Self::Sigmoid,
            "SiLU" => Self::SiLU,
            "Hardswish" => Self::Hardswish,
            "LeakyHardtanh" | "LeakyHardTanh" => Self::LeakyHardtanh {
                min: number("min_val", -1.0)?,
                max: number("max_val", 1.0)?,
                min_slope: number("min_slope", 0.01)?,
                max_slope: number("max_slope", 0.01)?,
            },
            "Softsign" => Self::Softsign,
            other => return Err(format!("unknown activation `{other}`")),
        })
    }

    #[inline(always)]
    pub(crate) fn apply(&self, channel: usize, values: &mut [f32]) {
        match self {
            Self::Tanh => values.iter_mut().for_each(|x| *x = fast_tanh(*x)),
            Self::Hardtanh => values.iter_mut().for_each(|x| *x = x.clamp(-1.0, 1.0)),
            Self::ReLU => values
                .iter_mut()
                .for_each(|x| *x = if *x > 0.0 { *x } else { 0.0 }),
            Self::LeakyReLU(slope) => values.iter_mut().for_each(|x| *x = leaky(*x, *slope)),
            Self::PReLU(slopes) => {
                let slope = slopes[channel % slopes.len()];
                values.iter_mut().for_each(|x| *x = leaky(*x, slope));
            }
            Self::Sigmoid => values.iter_mut().for_each(|x| *x = sigmoid(*x)),
            Self::SiLU => values.iter_mut().for_each(|x| *x *= sigmoid(*x)),
            Self::Hardswish => values.iter_mut().for_each(|x| {
                let clamped = (*x + 3.0).clamp(0.0, 6.0);
                *x = *x * clamped * (1.0 / 6.0);
            }),
            Self::LeakyHardtanh {
                min,
                max,
                min_slope,
                max_slope,
            } => values.iter_mut().for_each(|x| {
                *x = if *x < *min {
                    (*x - min) * min_slope + min
                } else if *x > *max {
                    (*x - max) * max_slope + max
                } else {
                    *x
                }
            }),
            Self::Softsign => values.iter_mut().for_each(|x| *x /= 1.0 + libm::fabsf(*x)),
        }
    }
}

#[inline(always)]
fn leaky(x: f32, slope: f32) -> f32 {
    if x > 0.0 {
        x
    } else {
        slope * x
    }
}

#[inline(always)]
fn sigmoid(x: f32) -> f32 {
    1.0 / (1.0 + libm::expf(-x))
}

const TANH_A: f32 = 2.455_507_507_029_56_f64 as f32;
const TANH_B: f32 = 0.893_229_853_513_558_f64 as f32;
const TANH_C: f32 = 0.821_226_666_969_744_f64 as f32;
const TANH_D: f32 = 2.445_066_346_522_99_f64 as f32;
const TANH_E: f32 = 0.814_642_734_961_073_f64 as f32;

#[inline(always)]
pub(crate) fn fast_tanh(x: f32) -> f32 {
    let ax = libm::fabsf(x);
    let x2 = x * x;

    (x * (TANH_A + TANH_A * ax + (TANH_B + TANH_C * ax) * x2))
        / (TANH_D + (TANH_D + x2) * libm::fabsf(x + TANH_E * x * ax))
}

#[inline(always)]
pub(crate) fn fast_sigmoid(x: f32) -> f32 {
    0.5 * (fast_tanh(x * 0.5) + 1.0)
}
