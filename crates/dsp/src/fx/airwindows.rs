use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::traits::Effect;

pub const AIRWINDOWS: &str = "airwindows";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AirwindowsStandIn {
    Saturation { drive_db: f32, tone: f32 },
    Reverb,
    Bypass,
}

pub struct AirwindowsAlgorithm {
    pub name: &'static str,
    pub params: &'static [&'static str],
    pub stand_in: AirwindowsStandIn,
}

pub const ALGORITHMS: [AirwindowsAlgorithm; 13] = [
    AirwindowsAlgorithm {
        name: "ToTape9",
        params: &[
            "input", "tilt", "shape", "flutter", "flutspd", "bias", "headbmp", "headfrq", "output",
        ],
        stand_in: AirwindowsStandIn::Saturation {
            drive_db: 3.0,
            tone: -0.2,
        },
    },
    AirwindowsAlgorithm {
        name: "Tube2",
        params: &["input", "tube"],
        stand_in: AirwindowsStandIn::Saturation {
            drive_db: 6.0,
            tone: 0.0,
        },
    },
    AirwindowsAlgorithm {
        name: "Galactic3",
        params: &[
            "replace", "brightns", "detune", "derez", "bigness", "drywet",
        ],
        stand_in: AirwindowsStandIn::Reverb,
    },
    AirwindowsAlgorithm {
        name: "FireAmp",
        params: &["gain", "tone", "output", "drywet"],
        stand_in: AirwindowsStandIn::Saturation {
            drive_db: 18.0,
            tone: 0.3,
        },
    },
    AirwindowsAlgorithm {
        name: "Cabs2",
        params: &["lowpass", "hipass"],
        stand_in: AirwindowsStandIn::Bypass,
    },
    AirwindowsAlgorithm {
        name: "Verbity2",
        params: &["rmsize", "sustain", "mulch", "wetness"],
        stand_in: AirwindowsStandIn::Reverb,
    },
    AirwindowsAlgorithm {
        name: "kCathedral5",
        params: &["regen", "derez", "filter", "earlyrf", "positin", "drywet"],
        stand_in: AirwindowsStandIn::Reverb,
    },
    AirwindowsAlgorithm {
        name: "kPlate140",
        params: &["input", "regen", "derez", "predlay", "wetness"],
        stand_in: AirwindowsStandIn::Reverb,
    },
    AirwindowsAlgorithm {
        name: "GrindAmp",
        params: &["gain", "tone", "output", "drywet"],
        stand_in: AirwindowsStandIn::Saturation {
            drive_db: 20.0,
            tone: 0.1,
        },
    },
    AirwindowsAlgorithm {
        name: "LeadAmp",
        params: &["gain", "tone", "output", "drywet"],
        stand_in: AirwindowsStandIn::Saturation {
            drive_db: 24.0,
            tone: 0.2,
        },
    },
    AirwindowsAlgorithm {
        name: "BassAmp",
        params: &["high", "dry", "dub", "sub"],
        stand_in: AirwindowsStandIn::Saturation {
            drive_db: 6.0,
            tone: -0.3,
        },
    },
    AirwindowsAlgorithm {
        name: "Vibrato",
        params: &["speed", "depth", "fmspeed", "fmdepth", "invwet"],
        stand_in: AirwindowsStandIn::Bypass,
    },
    AirwindowsAlgorithm {
        name: "Channel9",
        params: &["consoletype", "drive", "output"],
        stand_in: AirwindowsStandIn::Saturation {
            drive_db: 2.0,
            tone: 0.0,
        },
    },
];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct AirwindowsParams {
    pub algorithm: String,
    #[serde(default)]
    pub values: BTreeMap<String, f32>,
    #[serde(default = "full_mix")]
    pub mix: f32,
}

fn full_mix() -> f32 {
    1.0
}

pub fn algorithm(name: &str) -> Option<&'static AirwindowsAlgorithm> {
    ALGORITHMS.iter().find(|algorithm| algorithm.name == name)
}

pub fn param_key(upstream: &str) -> String {
    upstream
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|character| character.to_ascii_lowercase())
        .collect()
}

struct Validated {
    entry: &'static AirwindowsAlgorithm,
    values: Vec<(usize, f32)>,
}

fn validate(params: &AirwindowsParams) -> Result<Validated, String> {
    let entry = algorithm(&params.algorithm).ok_or_else(|| {
        let names: Vec<&str> = ALGORITHMS.iter().map(|algorithm| algorithm.name).collect();

        format!(
            "airwindows.algorithm `{}` is not curated (use {})",
            params.algorithm,
            names.join(", ")
        )
    })?;

    if !(0.0..=1.0).contains(&params.mix) || !params.mix.is_finite() {
        return Err("airwindows.mix must be within 0..1".into());
    }

    let mut values = Vec::with_capacity(params.values.len());

    for (key, value) in &params.values {
        let index = entry
            .params
            .iter()
            .position(|param| param == key)
            .ok_or_else(|| {
                format!(
                    "airwindows.values: `{}` has no `{key}` (use {})",
                    entry.name,
                    entry.params.join(", ")
                )
            })?;

        if !(0.0..=1.0).contains(value) || !value.is_finite() {
            return Err(format!("airwindows.values.{key} must be within 0..1"));
        }

        values.push((index, *value));
    }

    Ok(Validated { entry, values })
}

pub(crate) fn create(
    params: &AirwindowsParams,
    sample_rate: f32,
) -> Result<Box<dyn Effect>, String> {
    let Validated { entry, values } = validate(params)?;

    #[cfg(feature = "native-fx")]
    {
        native::AirwindowsEffect::new(entry, &values, params.mix, sample_rate)
            .map(|effect| Box::new(effect) as Box<dyn Effect>)
    }

    #[cfg(not(feature = "native-fx"))]
    {
        let _ = values;

        stand_in::create(entry, params.mix, sample_rate)
    }
}

#[cfg(feature = "native-fx")]
pub(crate) fn wet(
    name: &str,
    values: &[(&str, f32)],
    sample_rate: f32,
) -> Result<Box<dyn Effect>, String> {
    let params = AirwindowsParams {
        algorithm: name.to_string(),
        values: values
            .iter()
            .map(|(key, value)| (key.to_string(), *value))
            .collect(),
        mix: 1.0,
    };

    create(&params, sample_rate)
}

#[cfg(feature = "native-fx")]
mod native {
    use std::ffi::CString;
    use std::ptr::NonNull;

    use fx_sys as sys;

    use super::AirwindowsAlgorithm;
    use crate::dsp::flush_denormal;
    use crate::traits::Effect;

    const CHUNK_FRAMES: usize = 256;

    pub(crate) struct AirwindowsEffect {
        handle: NonNull<sys::NodawAw>,
        mix: f32,
        in_left: Vec<f32>,
        in_right: Vec<f32>,
        out_left: Vec<f32>,
        out_right: Vec<f32>,
    }

    // The handle is owned exclusively by this effect and only used through `&mut self`.
    unsafe impl Send for AirwindowsEffect {}

    impl AirwindowsEffect {
        pub(crate) fn new(
            entry: &AirwindowsAlgorithm,
            values: &[(usize, f32)],
            mix: f32,
            sample_rate: f32,
        ) -> Result<Self, String> {
            let name = CString::new(entry.name).map_err(|error| error.to_string())?;
            let raw = unsafe { sys::nodaw_aw_create(name.as_ptr(), sample_rate) };
            let handle = NonNull::new(raw)
                .ok_or_else(|| format!("airwindows: `{}` could not be created", entry.name))?;

            for (index, value) in values {
                unsafe { sys::nodaw_aw_set_param(handle.as_ptr(), *index as i32, *value) };
            }

            Ok(Self {
                handle,
                mix,
                in_left: vec![0.0; CHUNK_FRAMES],
                in_right: vec![0.0; CHUNK_FRAMES],
                out_left: vec![0.0; CHUNK_FRAMES],
                out_right: vec![0.0; CHUNK_FRAMES],
            })
        }
    }

    impl Effect for AirwindowsEffect {
        fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
            let mut start = 0;

            while start < frames {
                let count = (frames - start).min(CHUNK_FRAMES);

                for frame in 0..count {
                    self.in_left[frame] = input[(start + frame) * 2];
                    self.in_right[frame] = input[(start + frame) * 2 + 1];
                }

                unsafe {
                    sys::nodaw_aw_process(
                        self.handle.as_ptr(),
                        self.in_left.as_ptr(),
                        self.in_right.as_ptr(),
                        self.out_left.as_mut_ptr(),
                        self.out_right.as_mut_ptr(),
                        count as i32,
                    );
                }

                for frame in 0..count {
                    let dry = 1.0 - self.mix;

                    output[(start + frame) * 2] =
                        flush_denormal(self.in_left[frame] * dry + self.out_left[frame] * self.mix);
                    output[(start + frame) * 2 + 1] = flush_denormal(
                        self.in_right[frame] * dry + self.out_right[frame] * self.mix,
                    );
                }

                start += count;
            }
        }

        fn reset(&mut self) {
            unsafe { sys::nodaw_aw_reset(self.handle.as_ptr()) };
        }
    }

    impl Drop for AirwindowsEffect {
        fn drop(&mut self) {
            unsafe { sys::nodaw_aw_destroy(self.handle.as_ptr()) };
        }
    }
}

#[cfg(not(feature = "native-fx"))]
mod stand_in {
    use super::{AirwindowsAlgorithm, AirwindowsStandIn};
    use crate::fx::reverb::{ReverbEffect, ReverbParams};
    use crate::fx::reverb_spaces::ReverbSpace;
    use crate::fx::saturation::{SaturationEffect, SaturationParams};
    use crate::traits::Effect;

    struct StandIn {
        inner: Option<Box<dyn Effect>>,
        name: &'static str,
    }

    impl Effect for StandIn {
        fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32) {
            match &mut self.inner {
                Some(effect) => effect.render(input, output, frames, sample_rate),
                None => output[..frames * 2].copy_from_slice(&input[..frames * 2]),
            }
        }

        fn reset(&mut self) {
            if let Some(effect) = &mut self.inner {
                effect.reset();
            }
        }

        fn substitutes_for(&self) -> Option<&'static str> {
            Some(self.name)
        }
    }

    pub(super) fn create(
        entry: &'static AirwindowsAlgorithm,
        mix: f32,
        sample_rate: f32,
    ) -> Result<Box<dyn Effect>, String> {
        let inner: Option<Box<dyn Effect>> = match entry.stand_in {
            AirwindowsStandIn::Saturation { drive_db, tone } => {
                Some(Box::new(SaturationEffect::new(
                    &SaturationParams {
                        drive_db,
                        tone,
                        mix,
                    },
                    sample_rate,
                )?))
            }
            AirwindowsStandIn::Reverb => Some(Box::new(ReverbEffect::new(
                &ReverbParams {
                    space: ReverbSpace::Fdn,
                    mix: 0.3 * mix,
                    ..ReverbParams::default()
                },
                sample_rate,
            )?)),
            AirwindowsStandIn::Bypass => None,
        };

        Ok(Box::new(StandIn {
            inner,
            name: entry.name,
        }))
    }
}
