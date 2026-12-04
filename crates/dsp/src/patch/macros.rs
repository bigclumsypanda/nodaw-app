use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::params::{PatchNode, PatchParams};
use super::text::{parse_number, PatchTextError};
use crate::zzfx::ZZFX_FIELDS;

impl PatchNode {
    pub fn settable_fields(&self) -> &'static [&'static str] {
        match self {
            PatchNode::Osc { .. } | PatchNode::Noise { .. } | PatchNode::Gain { .. } => &["level"],
            PatchNode::Zzfx { .. } => &ZZFX_FIELDS,
            PatchNode::Sample { .. } => &["level", "tuneCents"],
            PatchNode::Filter { .. } => &["cutoffHz", "resonance"],
            PatchNode::Delay { .. } => &["frames", "mix", "feedback"],
            PatchNode::Mix { .. } => &["level"],
            PatchNode::Distortion { .. } => &["drive", "tone", "mix"],
            PatchNode::Chorus { .. } => &["rateHz", "depth", "mix"],
            PatchNode::Reverb { .. } => &["room", "damp", "mix"],
            PatchNode::Env { .. } => &["attackS", "decayS", "sustain", "releaseS", "amount"],
            PatchNode::Lfo { .. } => &["rateHz", "amount"],
        }
    }

    pub fn vary_fields(&self) -> &'static [&'static str] {
        match self {
            PatchNode::Osc { .. } => &["level", "octave", "semitone", "fineCents", "pulseWidth"],
            PatchNode::Noise { .. } => &["level"],
            PatchNode::Zzfx { .. } => &ZZFX_FIELDS,
            PatchNode::Sample { .. } => &["level", "tuneCents", "startS"],
            PatchNode::Filter { .. } => &["cutoffHz", "resonance"],
            PatchNode::Gain { .. } => &["level"],
            PatchNode::Delay { .. } => &["frames", "mix", "feedback"],
            PatchNode::Mix { .. } => &["level"],
            PatchNode::Distortion { .. } => &["drive", "tone", "mix"],
            PatchNode::Chorus { .. } => &["rateHz", "depth", "mix"],
            PatchNode::Reverb { .. } => &["room", "damp", "mix"],
            PatchNode::Env { .. } => &["attackS", "decayS", "sustain", "releaseS", "amount"],
            PatchNode::Lfo { .. } => &["rateHz", "amount"],
        }
    }

    pub fn numeric_field(&self, param: &str) -> Option<f32> {
        match self {
            PatchNode::Osc { level, .. } | PatchNode::Noise { level, .. } if param == "level" => {
                Some(*level)
            }
            PatchNode::Zzfx { params, .. } => params.field(param),
            PatchNode::Sample { level, .. } if param == "level" => Some(*level),
            PatchNode::Sample { tune_cents, .. } if param == "tuneCents" => Some(*tune_cents),
            PatchNode::Sample { start_s, .. } if param == "startS" => Some(*start_s),
            PatchNode::Filter { cutoff_hz, .. } if param == "cutoffHz" => Some(*cutoff_hz),
            PatchNode::Filter { resonance, .. } if param == "resonance" => Some(*resonance),
            PatchNode::Gain { level, .. } if param == "level" => Some(*level),
            PatchNode::Delay { frames, .. } if param == "frames" => Some(*frames as f32),
            PatchNode::Delay { mix, .. } if param == "mix" => Some(*mix),
            PatchNode::Delay { feedback, .. } if param == "feedback" => Some(*feedback),
            PatchNode::Mix { level, .. } if param == "level" => Some(*level),
            PatchNode::Distortion { drive, .. } if param == "drive" => Some(*drive),
            PatchNode::Distortion { tone, .. } if param == "tone" => Some(*tone),
            PatchNode::Distortion { mix, .. } if param == "mix" => Some(*mix),
            PatchNode::Chorus { rate_hz, .. } if param == "rateHz" => Some(*rate_hz),
            PatchNode::Chorus { depth, .. } if param == "depth" => Some(*depth),
            PatchNode::Chorus { mix, .. } if param == "mix" => Some(*mix),
            PatchNode::Reverb { room, .. } if param == "room" => Some(*room),
            PatchNode::Reverb { damp, .. } if param == "damp" => Some(*damp),
            PatchNode::Reverb { mix, .. } if param == "mix" => Some(*mix),
            PatchNode::Env { attack_s, .. } if param == "attackS" => Some(*attack_s),
            PatchNode::Env { decay_s, .. } if param == "decayS" => Some(*decay_s),
            PatchNode::Env { sustain, .. } if param == "sustain" => Some(*sustain),
            PatchNode::Env { release_s, .. } if param == "releaseS" => Some(*release_s),
            PatchNode::Env { amount, .. } if param == "amount" => Some(*amount),
            PatchNode::Lfo { rate_hz, .. } if param == "rateHz" => Some(*rate_hz),
            PatchNode::Lfo { amount, .. } if param == "amount" => Some(*amount),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum MacroCurve {
    Linear,
    Exp,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PatchMacroDecl {
    pub name: String,
    pub node: String,
    pub param: String,
    pub min: f32,
    pub max: f32,
    pub curve: MacroCurve,
    pub default: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PatchVaryDecl {
    pub node: String,
    pub param: String,
    pub min: f32,
    pub max: f32,
}

impl PatchParams {
    pub(crate) fn validate_macros(&self) -> Result<(), String> {
        let mut names: Vec<&str> = Vec::with_capacity(self.macros.len());

        for declaration in &self.macros {
            let name = declaration.name.as_str();

            if !macro_name(name) {
                return Err(format!(
                    "patch macro `{name}` name must match ^[A-Za-z_][A-Za-z0-9_]*$"
                ));
            }

            if names.contains(&name) {
                return Err(format!("duplicate patch macro name `{name}`"));
            }

            names.push(name);

            let Some(node) = self.nodes.iter().find(|node| node.id() == declaration.node) else {
                return Err(format!(
                    "patch macro `{name}`: node `{}` does not exist",
                    declaration.node
                ));
            };

            if node.numeric_field(&declaration.param).is_none() {
                return Err(format!(
                    "patch macro `{name}`: node `{}` ({}) has no settable field `{}` (settable: {})",
                    declaration.node,
                    node.kind(),
                    declaration.param,
                    node.settable_fields().join(", ")
                ));
            }

            if !declaration.min.is_finite()
                || !declaration.max.is_finite()
                || declaration.min >= declaration.max
            {
                return Err(format!(
                    "patch macro `{name}`: range must satisfy min < max, got {}..{}",
                    declaration.min, declaration.max
                ));
            }

            if declaration.curve == MacroCurve::Exp
                && (declaration.min <= 0.0 || declaration.max <= 0.0)
            {
                return Err(format!(
                    "patch macro `{name}`: exp curve needs positive range bounds, got {}..{}",
                    declaration.min, declaration.max
                ));
            }

            if !declaration.default.is_finite()
                || declaration.default < declaration.min
                || declaration.default > declaration.max
            {
                return Err(format!(
                    "patch macro `{name}`: default {} must be within {}..{}",
                    declaration.default, declaration.min, declaration.max
                ));
            }
        }

        Ok(())
    }

    pub(crate) fn validate_varies(&self) -> Result<(), String> {
        for declaration in &self.varies {
            let address = format!("{}.{}", declaration.node, declaration.param);
            let Some(node) = self.nodes.iter().find(|node| node.id() == declaration.node) else {
                return Err(format!(
                    "patch vary `{address}`: node `{}` does not exist",
                    declaration.node
                ));
            };

            if !node.vary_fields().contains(&declaration.param.as_str()) {
                return Err(format!(
                    "patch vary `{address}`: node `{}` ({}) has no numeric field `{}` (fields: {})",
                    declaration.node,
                    node.kind(),
                    declaration.param,
                    node.vary_fields().join(", ")
                ));
            }

            if !declaration.min.is_finite()
                || !declaration.max.is_finite()
                || declaration.min >= declaration.max
            {
                return Err(format!(
                    "patch vary `{address}`: range must satisfy min < max, got {}..{}",
                    declaration.min, declaration.max
                ));
            }
        }

        Ok(())
    }
}

pub(crate) fn parse_vary_decl(
    tokens: &[&str],
    line: usize,
) -> Result<PatchVaryDecl, PatchTextError> {
    let address = tokens.get(1).ok_or_else(|| {
        PatchTextError::new(
            line,
            "vary needs `<node>.<param>` and `range=min..max`, e.g. `vary osc1.fineCents range=-30..30`",
        )
    })?;
    let (node, param) = address
        .split_once('.')
        .filter(|(node, param)| !node.is_empty() && !param.is_empty())
        .ok_or_else(|| {
            PatchTextError::new(
                line,
                format!("vary target `{address}` must be `<node>.<param>`"),
            )
        })?;
    let number = |value: &str, label: &str| -> Result<f32, PatchTextError> {
        value.parse::<f32>().map_err(|_| {
            PatchTextError::new(
                line,
                format!("vary `{address}`: {label}={value} is not a number"),
            )
        })
    };
    let mut range: Option<(f32, f32)> = None;

    for token in &tokens[2..] {
        let (key, value) = token.split_once('=').ok_or_else(|| {
            PatchTextError::new(
                line,
                format!("vary `{address}`: expected `range=min..max`, got `{token}`"),
            )
        })?;

        match key {
            "range" => {
                let (min, max) = value.split_once("..").ok_or_else(|| {
                    PatchTextError::new(
                        line,
                        format!("vary `{address}`: range must be `min..max`, got `{value}`"),
                    )
                })?;

                range = Some((number(min, "range min")?, number(max, "range max")?));
            }
            other => {
                return Err(PatchTextError::new(
                    line,
                    format!("vary `{address}`: unknown parameter `{other}` (range)"),
                ));
            }
        }
    }

    let (min, max) = range.ok_or_else(|| {
        PatchTextError::new(line, format!("vary `{address}` needs `range=min..max`"))
    })?;

    if min >= max {
        return Err(PatchTextError::new(
            line,
            format!("vary `{address}`: range must satisfy min < max, got {min}..{max}"),
        ));
    }

    Ok(PatchVaryDecl {
        node: node.to_string(),
        param: param.to_string(),
        min,
        max,
    })
}

pub(crate) struct PendingMacro {
    pub(crate) name: String,
    pub(crate) node: String,
    pub(crate) param: String,
    pub(crate) min: f32,
    pub(crate) max: f32,
    pub(crate) curve: MacroCurve,
    pub(crate) default: Option<f32>,
}

pub(crate) fn parse_macro_decl(
    tokens: &[&str],
    line: usize,
) -> Result<PendingMacro, PatchTextError> {
    let name = tokens
        .get(1)
        .ok_or_else(|| {
            PatchTextError::new(
                line,
                "param needs a name, e.g. `param bright = filter1.cutoffHz range=200..8000`",
            )
        })?
        .to_string();

    if tokens.get(2).copied() != Some("=") {
        return Err(PatchTextError::new(
            line,
            format!(
                "param `{name}` needs `=`, e.g. `param {name} = filter1.cutoffHz range=200..8000`"
            ),
        ));
    }

    let address = tokens.get(3).ok_or_else(|| {
        PatchTextError::new(
            line,
            format!("param `{name}` needs `<node>.<param>`, e.g. `param {name} = filter1.cutoffHz range=200..8000`"),
        )
    })?;
    let (node, param) = address
        .split_once('.')
        .filter(|(node, param)| !node.is_empty() && !param.is_empty())
        .ok_or_else(|| {
            PatchTextError::new(
                line,
                format!("param `{name}` target `{address}` must be `<node>.<param>`"),
            )
        })?;

    let mut range: Option<(f32, f32)> = None;
    let mut curve = MacroCurve::Linear;
    let mut default: Option<f32> = None;

    for token in &tokens[4..] {
        let (key, value) = token.split_once('=').ok_or_else(|| {
            PatchTextError::new(
                line,
                format!("param `{name}`: expected `range=`, `curve=` or `default=`, got `{token}`"),
            )
        })?;

        match key {
            "range" => {
                let (min, max) = value.split_once("..").ok_or_else(|| {
                    PatchTextError::new(
                        line,
                        format!("param `{name}`: range must be `min..max`, got `{value}`"),
                    )
                })?;

                range = Some((
                    parse_number(min, line, "range min")?,
                    parse_number(max, line, "range max")?,
                ));
            }
            "curve" => {
                curve = match value.to_ascii_lowercase().as_str() {
                    "lin" | "linear" => MacroCurve::Linear,
                    "exp" | "exponential" => MacroCurve::Exp,
                    other => {
                        return Err(PatchTextError::new(
                            line,
                            format!("param `{name}`: unknown curve `{other}` (lin, exp)"),
                        ));
                    }
                };
            }
            "default" => default = Some(parse_number(value, line, "default")?),
            other => {
                return Err(PatchTextError::new(
                    line,
                    format!("param `{name}`: unknown parameter `{other}` (range, curve, default)"),
                ));
            }
        }
    }

    let (min, max) = range.ok_or_else(|| {
        PatchTextError::new(line, format!("param `{name}` needs `range=min..max`"))
    })?;

    if min >= max {
        return Err(PatchTextError::new(
            line,
            format!("param `{name}`: range must satisfy min < max, got {min}..{max}"),
        ));
    }

    Ok(PendingMacro {
        name,
        node: node.to_string(),
        param: param.to_string(),
        min,
        max,
        curve,
        default,
    })
}

fn macro_name(name: &str) -> bool {
    let mut bytes = name.bytes();

    match bytes.next() {
        Some(byte) if byte.is_ascii_alphabetic() || byte == b'_' => {}
        _ => return false,
    }

    bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}
