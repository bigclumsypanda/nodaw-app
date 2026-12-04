use core::fmt;

use crate::synth::lfo::LfoShape;
use crate::synth::osc::OscWaveform;
use crate::zzfx::{ZzfxParams, DEFAULT_ZZFX, ZZFX_FIELDS, ZZFX_FIELD_ALIASES};

use super::params::{FilterMode, ModTarget, PatchMacroDecl, PatchNode, PatchParams, PatchVaryDecl};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PatchTextError {
    pub line: usize,
    pub message: String,
}

impl PatchTextError {
    pub fn new(line: usize, message: impl Into<String>) -> Self {
        Self {
            line,
            message: message.into(),
        }
    }
}

impl fmt::Display for PatchTextError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.line == 0 {
            return write!(formatter, "{}", self.message);
        }

        write!(formatter, "line {}: {}", self.line, self.message)
    }
}

impl std::error::Error for PatchTextError {}

pub fn parse_patch_text(text: &str) -> Result<PatchParams, PatchTextError> {
    let mut nodes: Vec<PatchNode> = Vec::new();
    let mut pending_macros: Vec<super::macros::PendingMacro> = Vec::new();
    let mut varies: Vec<PatchVaryDecl> = Vec::new();
    let mut counters = [0usize; 13];
    let mut has_amp_env = false;

    for (index, raw_line) in text.lines().enumerate() {
        let line_number = index + 1;
        let line = raw_line.split('#').next().unwrap_or("").trim();

        if line.is_empty() {
            continue;
        }

        let tokens: Vec<&str> = line.split_whitespace().collect();
        let kind = tokens[0].to_ascii_lowercase();

        if kind == "param" {
            pending_macros.push(super::macros::parse_macro_decl(&tokens, line_number)?);

            continue;
        }

        if kind == "vary" {
            varies.push(super::macros::parse_vary_decl(&tokens, line_number)?);

            continue;
        }

        let mut cursor = 1usize;
        let mut id: Option<String> = None;
        let mut mode_word: Option<String> = None;

        if let Some(token) = tokens.get(cursor) {
            if !token.contains('=') && *token != "->" {
                if is_kind_word(&kind, token) {
                    mode_word = Some(token.to_ascii_lowercase());
                    cursor += 1;
                } else {
                    id = Some((*token).to_string());
                    cursor += 1;
                }
            }
        }

        if let Some(token) = tokens.get(cursor) {
            if !token.contains('=') && *token != "->" && is_kind_word(&kind, token) {
                mode_word = Some(token.to_ascii_lowercase());
                cursor += 1;
            }
        }

        let id = id.unwrap_or_else(|| {
            let slot = kind_slot(&kind);
            counters[slot] += 1;

            format!("{kind}{}", counters[slot])
        });

        let mut args: Vec<(&str, &str)> = Vec::new();
        let mut target: Option<(ModTarget, f32)> = None;

        while cursor < tokens.len() {
            let token = tokens[cursor];

            if token == "->" {
                let name = tokens
                    .get(cursor + 1)
                    .ok_or_else(|| PatchTextError::new(line_number, "`->` needs a target name"))?;
                let target_kind = parse_target(name)
                    .map_err(|message| PatchTextError::new(line_number, message))?;
                let amount = parse_key(tokens.get(cursor + 2).copied())
                    .filter(|(key, _)| *key == "amount")
                    .map(|(_, value)| parse_number(value, line_number, "amount"))
                    .transpose()?
                    .unwrap_or_else(|| default_amount(target_kind));

                target = Some((target_kind, amount));
                cursor += if tokens
                    .get(cursor + 2)
                    .map(|next| next.starts_with("amount="))
                    .unwrap_or(false)
                {
                    3
                } else {
                    2
                };
                continue;
            }

            let (key, value) = token.split_once('=').ok_or_else(|| {
                PatchTextError::new(
                    line_number,
                    format!("expected `key=value`, `->` or a node id, got `{token}`"),
                )
            })?;

            if target.is_some() && key == "amount" {
                return Err(PatchTextError::new(
                    line_number,
                    "`amount=` must follow the `-> target`",
                ));
            }

            args.push((key, value));
            cursor += 1;
        }

        let node = build_node(&kind, id, mode_word, &args, target, line_number)?;

        if matches!(
            node,
            PatchNode::Env {
                target: ModTarget::Amp,
                ..
            }
        ) {
            has_amp_env = true;
        }

        nodes.push(node);
    }

    if nodes.is_empty() {
        return Err(PatchTextError::new(0, "patch text has no nodes"));
    }

    if !has_amp_env {
        nodes.push(PatchNode::Env {
            id: "amp".into(),
            attack_s: 0.005,
            decay_s: 0.2,
            sustain: 0.7,
            release_s: 0.3,
            target: ModTarget::Amp,
            amount: 1.0,
        });
    }

    let mut macros = Vec::with_capacity(pending_macros.len());

    for pending in pending_macros {
        let default = pending.default.unwrap_or_else(|| {
            nodes
                .iter()
                .find(|node| node.id() == pending.node)
                .and_then(|node| node.numeric_field(&pending.param))
                .unwrap_or(0.0)
        });

        macros.push(PatchMacroDecl {
            name: pending.name,
            node: pending.node,
            param: pending.param,
            min: pending.min,
            max: pending.max,
            curve: pending.curve,
            default,
        });
    }

    let params = PatchParams {
        nodes,
        macros,
        varies,
        glide_s: 0.0,
    };

    params
        .validate()
        .map_err(|message| PatchTextError::new(0, message))?;

    Ok(params)
}

fn kind_slot(kind: &str) -> usize {
    match kind {
        "osc" => 0,
        "noise" => 1,
        "filter" => 2,
        "gain" => 3,
        "delay" => 4,
        "mix" => 5,
        "env" => 6,
        "distortion" => 7,
        "chorus" => 8,
        "reverb" => 9,
        "lfo" => 10,
        "sample" => 12,
        _ => 11,
    }
}

fn is_kind_word(kind: &str, token: &str) -> bool {
    let lower = token.to_ascii_lowercase();

    match kind {
        "osc" => matches!(lower.as_str(), "saw" | "pulse" | "triangle" | "sine"),
        "filter" => matches!(
            lower.as_str(),
            "lp" | "lowpass" | "hp" | "highpass" | "bp" | "bandpass"
        ),
        "lfo" => matches!(lower.as_str(), "sine" | "triangle" | "saw" | "square"),
        _ => false,
    }
}

fn parse_key(token: Option<&str>) -> Option<(&str, &str)> {
    let token = token?;
    let (key, value) = token.split_once('=')?;

    Some((key, value))
}

pub(crate) fn parse_number(value: &str, line: usize, name: &str) -> Result<f32, PatchTextError> {
    value
        .parse::<f32>()
        .map_err(|_| PatchTextError::new(line, format!("{name}={value} is not a number")))
}

fn parse_target(name: &str) -> Result<ModTarget, String> {
    match name.to_ascii_lowercase().as_str() {
        "amp" | "amp.level" => Ok(ModTarget::Amp),
        "pitch" | "osc.pitch" => Ok(ModTarget::Pitch),
        "filter.cutoff" | "cutoff" => Ok(ModTarget::FilterCutoff),
        "filter.resonance" | "resonance" => Ok(ModTarget::FilterResonance),
        "gain.level" | "gain" => Ok(ModTarget::GainLevel),
        "delay.mix" => Ok(ModTarget::DelayMix),
        "distortion.drive" | "drive" => Ok(ModTarget::DistortionDrive),
        "chorus.depth" | "depth" => Ok(ModTarget::ChorusDepth),
        "reverb.mix" | "reverb" => Ok(ModTarget::ReverbMix),
        other => Err(format!(
            "unknown modulation target `{other}` (amp, pitch, filter.cutoff, filter.resonance, gain.level, delay.mix, distortion.drive, chorus.depth, reverb.mix)"
        )),
    }
}

fn default_amount(target: ModTarget) -> f32 {
    match target {
        ModTarget::Amp => 1.0,
        ModTarget::Pitch => 0.2,
        ModTarget::FilterCutoff => 2.0,
        ModTarget::FilterResonance => 0.5,
        ModTarget::GainLevel => 0.5,
        ModTarget::DelayMix => 0.2,
        ModTarget::DistortionDrive => 0.5,
        ModTarget::ChorusDepth => 0.5,
        ModTarget::ReverbMix => 0.3,
    }
}

#[allow(clippy::too_many_arguments)]
fn build_node(
    kind: &str,
    id: String,
    mode_word: Option<String>,
    args: &[(&str, &str)],
    target: Option<(ModTarget, f32)>,
    line: usize,
) -> Result<PatchNode, PatchTextError> {
    let number_any = |keys: &[&str], default: f32| -> Result<f32, PatchTextError> {
        for key in keys {
            if let Some((_, value)) = args.iter().find(|(name, _)| name == key) {
                return parse_number(value, line, key);
            }
        }

        Ok(default)
    };
    let number =
        |key: &str, default: f32| -> Result<f32, PatchTextError> { number_any(&[key], default) };
    let integer_any = |keys: &[&str], default: i8| -> Result<i8, PatchTextError> {
        let value = number_any(keys, default as f32)?;

        if value.fract() != 0.0 {
            return Err(PatchTextError::new(
                line,
                format!("{}={value} must be a whole number", keys[0]),
            ));
        }

        Ok(value.clamp(-24.0, 24.0) as i8)
    };
    let text_any = |keys: &[&str]| -> Option<String> {
        keys.iter().find_map(|key| {
            args.iter()
                .find(|(name, _)| name == key)
                .map(|(_, value)| (*value).to_string())
        })
    };
    let unknown = |allowed: &[&str]| -> Result<(), PatchTextError> {
        for (key, _) in args {
            if !allowed.contains(key) {
                return Err(PatchTextError::new(
                    line,
                    format!(
                        "unknown `{kind}` parameter `{key}` (allowed: {})",
                        allowed.join(", ")
                    ),
                ));
            }
        }

        Ok(())
    };

    match kind {
        "osc" => {
            unknown(&[
                "level",
                "oct",
                "octave",
                "semi",
                "semitone",
                "fine",
                "finecents",
                "pw",
                "pulsewidth",
                "wave",
                "waveform",
            ])?;

            let waveform = if let Some(word) = mode_word {
                parse_waveform(&word).map_err(|message| PatchTextError::new(line, message))?
            } else if let Some(value) = text_any(&["wave", "waveform"]) {
                parse_waveform(&value).map_err(|message| PatchTextError::new(line, message))?
            } else {
                OscWaveform::Saw
            };

            Ok(PatchNode::Osc {
                id,
                waveform,
                level: number("level", 0.7)?,
                octave: integer_any(&["oct", "octave"], 0)?,
                semitone: integer_any(&["semi", "semitone"], 0)?,
                fine_cents: number_any(&["fine", "finecents"], 0.0)?,
                pulse_width: number_any(&["pw", "pulsewidth"], 0.5)?,
            })
        }
        "noise" => {
            unknown(&["level"])?;

            Ok(PatchNode::Noise {
                id,
                level: number("level", 0.3)?,
            })
        }
        "sample" => {
            unknown(&["path", "sound", "level", "tune", "start", "keytrack"])?;

            let keytrack = match text_any(&["keytrack"]).as_deref() {
                None | Some("off") => false,
                Some("on") => true,
                Some(other) => return Err(PatchTextError::new(line, format!("keytrack={other} must be on or off"))),
            };

            Ok(PatchNode::Sample {
                id,
                sound: text_any(&["sound"]).unwrap_or_default(),
                path: text_any(&["path"]).ok_or_else(|| PatchTextError::new(line, "`sample` needs path=<pack>/<file>.wav"))?,
                level: number("level", 1.0)?,
                tune_cents: number("tune", 0.0)?,
                start_s: number("start", 0.0)?,
                keytrack,
            })
        }
        "zzfx" => {
            let mut values = DEFAULT_ZZFX;

            for (key, value) in args {
                let lowered = key.to_ascii_lowercase();
                let index = ZZFX_FIELD_ALIASES
                    .iter()
                    .position(|aliases| aliases.contains(&lowered.as_str()))
                    .ok_or_else(|| {
                        let allowed: Vec<&str> = ZZFX_FIELD_ALIASES
                            .iter()
                            .copied()
                            .flatten()
                            .copied()
                            .collect();

                        PatchTextError::new(
                            line,
                            format!(
                                "unknown `zzfx` parameter `{key}` (allowed: {})",
                                allowed.join(", ")
                            ),
                        )
                    })?;
                let parsed = parse_number(value, line, key)?;

                if ZZFX_FIELDS[index] == "shape" && parsed.fract() != 0.0 {
                    return Err(PatchTextError::new(
                        line,
                        format!("{key}={parsed} must be a whole number"),
                    ));
                }

                values[index] = parsed;
            }

            Ok(PatchNode::Zzfx {
                id,
                params: ZzfxParams::from_array(&values),
            })
        }
        "filter" => {
            unknown(&["cutoff", "cutoffhz", "res", "resonance", "mode"])?;
            let mode_word = mode_word.or_else(|| text_any(&["mode"]));
            let mode = match mode_word {
                Some(word) => {
                    parse_filter_mode(&word).map_err(|message| PatchTextError::new(line, message))?
                }
                None => FilterMode::Lowpass,
            };

            Ok(PatchNode::Filter {
                id,
                mode,
                cutoff_hz: number_any(&["cutoff", "cutoffhz"], 1_200.0)?,
                resonance: number_any(&["res", "resonance"], 0.9)?,
            })
        }
        "gain" => {
            unknown(&["level"])?;

            Ok(PatchNode::Gain {
                id,
                level: number("level", 0.8)?,
            })
        }
        "delay" => {
            unknown(&["frames", "mix", "feedback"])?;
            let frames = number("frames", 12_000.0)?;

            Ok(PatchNode::Delay {
                id,
                frames: frames.max(0.0) as u32,
                mix: number("mix", 0.25)?,
                feedback: number("feedback", 0.3)?,
            })
        }
        "mix" => {
            unknown(&["with", "level"])?;
            let source = text_any(&["with"])
                .ok_or_else(|| PatchTextError::new(line, "mix needs `with=<source node id>`"))?;

            Ok(PatchNode::Mix {
                id,
                source,
                level: number("level", 0.5)?,
            })
        }
        "distortion" => {
            unknown(&["drive", "tone", "mix"])?;

            Ok(PatchNode::Distortion {
                id,
                drive: number("drive", 0.5)?,
                tone: number("tone", 0.5)?,
                mix: number("mix", 1.0)?,
            })
        }
        "chorus" => {
            unknown(&["rate", "ratehz", "depth", "mix"])?;

            Ok(PatchNode::Chorus {
                id,
                rate_hz: number_any(&["rate", "ratehz"], 1.5)?,
                depth: number("depth", 0.5)?,
                mix: number("mix", 0.5)?,
            })
        }
        "reverb" => {
            unknown(&["room", "damp", "mix"])?;

            Ok(PatchNode::Reverb {
                id,
                room: number("room", 0.6)?,
                damp: number("damp", 0.5)?,
                mix: number("mix", 0.35)?,
            })
        }
        "env" => {
            unknown(&["a", "attack", "d", "decay", "s", "sustain", "r", "release"])?;
            let (target, amount) = target.ok_or_else(|| {
                PatchTextError::new(line, "env needs a target, e.g. `-> amp` or `-> filter.cutoff`")
            })?;

            Ok(PatchNode::Env {
                id,
                attack_s: number_any(&["a", "attack"], 0.01)?,
                decay_s: number_any(&["d", "decay"], 0.3)?,
                sustain: number_any(&["s", "sustain"], 0.5)?,
                release_s: number_any(&["r", "release"], 0.3)?,
                target,
                amount,
            })
        }
        "lfo" => {
            unknown(&["rate", "ratehz", "amount", "shape"])?;
            let (target, amount) = target
                .ok_or_else(|| PatchTextError::new(line, "lfo needs a target, e.g. `-> pitch`"))?;
            let shape = if let Some(word) = mode_word {
                parse_shape(&word).map_err(|message| PatchTextError::new(line, message))?
            } else if let Some(value) = text_any(&["shape"]) {
                parse_shape(&value).map_err(|message| PatchTextError::new(line, message))?
            } else {
                LfoShape::Sine
            };

            Ok(PatchNode::Lfo {
                id,
                shape,
                rate_hz: number_any(&["rate", "ratehz"], 4.0)?,
                target,
                amount,
            })
        }
        other => Err(PatchTextError::new(
            line,
            format!(
                "unknown node kind `{other}` (expected osc, noise, filter, gain, delay, mix, env, lfo, distortion, chorus, reverb, zzfx, sample)"
            ),
        )),
    }
}

fn parse_waveform(value: &str) -> Result<OscWaveform, String> {
    match value.to_ascii_lowercase().as_str() {
        "saw" => Ok(OscWaveform::Saw),
        "pulse" | "square" => Ok(OscWaveform::Pulse),
        "triangle" | "tri" => Ok(OscWaveform::Triangle),
        "sine" => Ok(OscWaveform::Sine),
        "noise" => Ok(OscWaveform::Noise),
        other => Err(format!(
            "unknown oscillator waveform `{other}` (saw, pulse, triangle, sine, noise)"
        )),
    }
}

fn parse_filter_mode(value: &str) -> Result<FilterMode, String> {
    match value.to_ascii_lowercase().as_str() {
        "lp" | "lowpass" => Ok(FilterMode::Lowpass),
        "hp" | "highpass" => Ok(FilterMode::Highpass),
        "bp" | "bandpass" => Ok(FilterMode::Bandpass),
        other => Err(format!("unknown filter mode `{other}` (lp, hp, bp)")),
    }
}

fn parse_shape(value: &str) -> Result<LfoShape, String> {
    match value.to_ascii_lowercase().as_str() {
        "sine" => Ok(LfoShape::Sine),
        "triangle" => Ok(LfoShape::Triangle),
        "saw" => Ok(LfoShape::Saw),
        "square" => Ok(LfoShape::Square),
        other => Err(format!(
            "unknown lfo shape `{other}` (sine, triangle, saw, square)"
        )),
    }
}
