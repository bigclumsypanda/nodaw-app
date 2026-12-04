use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::synth::lfo::LfoShape;
use crate::synth::osc::OscWaveform;
use crate::zzfx::ZzfxParams;

pub use super::macros::{MacroCurve, PatchMacroDecl, PatchVaryDecl};

pub mod ranges {
    pub const OSC_LEVEL: (f32, f32) = (0.0, 1.5);
    pub const OSC_OCTAVE: (i32, i32) = (-3, 3);
    pub const OSC_SEMITONE: (i32, i32) = (-12, 12);
    pub const OSC_FINE_CENTS: (f32, f32) = (-100.0, 100.0);
    pub const OSC_PULSE_WIDTH: (f32, f32) = (0.05, 0.95);
    pub const NOISE_LEVEL: (f32, f32) = (0.0, 1.0);
    pub const FILTER_CUTOFF_HZ: (f32, f32) = (20.0, 20_000.0);
    pub const FILTER_RESONANCE: (f32, f32) = (0.5, 8.0);
    pub const GAIN_LEVEL: (f32, f32) = (0.0, 2.0);
    pub const DELAY_FRAMES: (u32, u32) = (1, 24_000);
    pub const DELAY_MIX: (f32, f32) = (0.0, 1.0);
    pub const DELAY_FEEDBACK: (f32, f32) = (0.0, 0.9);
    pub const MIX_LEVEL: (f32, f32) = (0.0, 1.5);
    pub const ENV_TIME: (f32, f32) = (0.0, 30.0);
    pub const ENV_SUSTAIN: (f32, f32) = (0.0, 1.0);
    pub const MOD_AMOUNT: (f32, f32) = (-12.0, 12.0);
    pub const LFO_RATE_HZ: (f32, f32) = (0.01, 20.0);
    pub const DISTORTION_DRIVE: (f32, f32) = (0.0, 1.0);
    pub const DISTORTION_TONE: (f32, f32) = (0.0, 1.0);
    pub const DISTORTION_MIX: (f32, f32) = (0.0, 1.0);
    pub const CHORUS_RATE_HZ: (f32, f32) = (0.01, 10.0);
    pub const CHORUS_DEPTH: (f32, f32) = (0.0, 1.0);
    pub const CHORUS_MIX: (f32, f32) = (0.0, 1.0);
    pub const REVERB_ROOM: (f32, f32) = (0.0, 1.0);
    pub const REVERB_DAMP: (f32, f32) = (0.0, 1.0);
    pub const REVERB_MIX: (f32, f32) = (0.0, 1.0);
    pub const SAMPLE_LEVEL: (f32, f32) = (0.0, 2.0);
    pub const SAMPLE_TUNE_CENTS: (f32, f32) = (-2400.0, 2400.0);
    pub const SAMPLE_START_S: (f32, f32) = (0.0, 2.0);
}

pub const PATCH: &str = "patch";

pub const MAX_PATCH_NODES: usize = 64;
pub const MAX_PATCH_SOURCES: usize = 16;
pub const MAX_PATCH_DELAY_FRAMES: u32 = 24_000;
pub const MAX_PATCH_VOICES: usize = 8;
pub const MAX_PATCH_COST: usize = 48;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum FilterMode {
    Lowpass,
    Highpass,
    Bandpass,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum ModTarget {
    Amp,
    Pitch,
    FilterCutoff,
    FilterResonance,
    GainLevel,
    DelayMix,
    DistortionDrive,
    ChorusDepth,
    ReverbMix,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum PatchNode {
    Osc {
        id: String,
        waveform: OscWaveform,
        level: f32,
        octave: i8,
        semitone: i8,
        fine_cents: f32,
        pulse_width: f32,
    },
    Noise {
        id: String,
        level: f32,
    },
    Zzfx {
        id: String,
        #[serde(default)]
        params: ZzfxParams,
    },
    Sample {
        id: String,
        #[serde(default)]
        sound: String,
        path: String,
        level: f32,
        tune_cents: f32,
        start_s: f32,
        #[serde(default)]
        keytrack: bool,
    },
    Filter {
        id: String,
        mode: FilterMode,
        cutoff_hz: f32,
        resonance: f32,
    },
    Gain {
        id: String,
        level: f32,
    },
    Delay {
        id: String,
        frames: u32,
        mix: f32,
        feedback: f32,
    },
    Mix {
        id: String,
        source: String,
        level: f32,
    },
    Distortion {
        id: String,
        drive: f32,
        tone: f32,
        mix: f32,
    },
    Chorus {
        id: String,
        rate_hz: f32,
        depth: f32,
        mix: f32,
    },
    Reverb {
        id: String,
        room: f32,
        damp: f32,
        mix: f32,
    },
    Env {
        id: String,
        attack_s: f32,
        decay_s: f32,
        sustain: f32,
        release_s: f32,
        target: ModTarget,
        amount: f32,
    },
    Lfo {
        id: String,
        shape: LfoShape,
        rate_hz: f32,
        target: ModTarget,
        amount: f32,
    },
}

impl PatchNode {
    pub fn id(&self) -> &str {
        match self {
            PatchNode::Osc { id, .. }
            | PatchNode::Noise { id, .. }
            | PatchNode::Zzfx { id, .. }
            | PatchNode::Sample { id, .. }
            | PatchNode::Filter { id, .. }
            | PatchNode::Gain { id, .. }
            | PatchNode::Delay { id, .. }
            | PatchNode::Mix { id, .. }
            | PatchNode::Distortion { id, .. }
            | PatchNode::Chorus { id, .. }
            | PatchNode::Reverb { id, .. }
            | PatchNode::Env { id, .. }
            | PatchNode::Lfo { id, .. } => id,
        }
    }

    pub fn is_source(&self) -> bool {
        matches!(
            self,
            PatchNode::Osc { .. }
                | PatchNode::Noise { .. }
                | PatchNode::Zzfx { .. }
                | PatchNode::Sample { .. }
        )
    }

    pub fn kind(&self) -> &'static str {
        match self {
            PatchNode::Osc { .. } => "osc",
            PatchNode::Noise { .. } => "noise",
            PatchNode::Zzfx { .. } => "zzfx",
            PatchNode::Sample { .. } => "sample",
            PatchNode::Filter { .. } => "filter",
            PatchNode::Gain { .. } => "gain",
            PatchNode::Delay { .. } => "delay",
            PatchNode::Mix { .. } => "mix",
            PatchNode::Distortion { .. } => "distortion",
            PatchNode::Chorus { .. } => "chorus",
            PatchNode::Reverb { .. } => "reverb",
            PatchNode::Env { .. } => "env",
            PatchNode::Lfo { .. } => "lfo",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PatchParams {
    pub nodes: Vec<PatchNode>,
    #[serde(default)]
    pub glide_s: f32,
    #[serde(default)]
    pub macros: Vec<PatchMacroDecl>,
    #[serde(default)]
    pub varies: Vec<PatchVaryDecl>,
}

impl PatchParams {
    pub fn validate(&self) -> Result<(), String> {
        if self.nodes.is_empty() {
            return Err("patch needs at least one node".into());
        }

        if self.nodes.len() > MAX_PATCH_NODES {
            return Err(format!("patch holds more than {MAX_PATCH_NODES} nodes"));
        }

        let mut ids: Vec<&str> = Vec::with_capacity(self.nodes.len());
        let mut sources = 0usize;
        let mut amp_envs = 0usize;

        for node in &self.nodes {
            if !safe_identifier(node.id()) {
                return Err(format!(
                    "patch node id `{}` must be 1..64 bytes, start alphanumeric and use only a-z, 0-9, `-`, `_` or `.`",
                    node.id()
                ));
            }

            if ids.contains(&node.id()) {
                return Err(format!("duplicate patch node id `{}`", node.id()));
            }

            if node.is_source() {
                sources += 1;
            }

            match node {
                PatchNode::Osc {
                    waveform,
                    level,
                    octave,
                    semitone,
                    fine_cents,
                    pulse_width,
                    ..
                } => {
                    let _ = waveform;
                    range(
                        "level",
                        *level,
                        ranges::OSC_LEVEL.0,
                        ranges::OSC_LEVEL.1,
                        node,
                    )?;
                    int_range(
                        "octave",
                        *octave as i32,
                        ranges::OSC_OCTAVE.0,
                        ranges::OSC_OCTAVE.1,
                        node,
                    )?;
                    int_range(
                        "semitone",
                        *semitone as i32,
                        ranges::OSC_SEMITONE.0,
                        ranges::OSC_SEMITONE.1,
                        node,
                    )?;
                    range(
                        "fineCents",
                        *fine_cents,
                        ranges::OSC_FINE_CENTS.0,
                        ranges::OSC_FINE_CENTS.1,
                        node,
                    )?;
                    range(
                        "pulseWidth",
                        *pulse_width,
                        ranges::OSC_PULSE_WIDTH.0,
                        ranges::OSC_PULSE_WIDTH.1,
                        node,
                    )?;
                }
                PatchNode::Noise { level, .. } => range(
                    "level",
                    *level,
                    ranges::NOISE_LEVEL.0,
                    ranges::NOISE_LEVEL.1,
                    node,
                )?,
                PatchNode::Zzfx { params, .. } => params
                    .validate()
                    .map_err(|message| format!("patch node `{}`: {message}", node.id()))?,
                PatchNode::Sample {
                    path,
                    level,
                    tune_cents,
                    start_s,
                    ..
                } => {
                    crate::sampler::sfz::validate_sample_path(path)
                        .map_err(|message| format!("patch node `{}`: {message}", node.id()))?;
                    range(
                        "level",
                        *level,
                        ranges::SAMPLE_LEVEL.0,
                        ranges::SAMPLE_LEVEL.1,
                        node,
                    )?;
                    range(
                        "tuneCents",
                        *tune_cents,
                        ranges::SAMPLE_TUNE_CENTS.0,
                        ranges::SAMPLE_TUNE_CENTS.1,
                        node,
                    )?;
                    range(
                        "startS",
                        *start_s,
                        ranges::SAMPLE_START_S.0,
                        ranges::SAMPLE_START_S.1,
                        node,
                    )?;
                }
                PatchNode::Filter {
                    cutoff_hz,
                    resonance,
                    ..
                } => {
                    range(
                        "cutoffHz",
                        *cutoff_hz,
                        ranges::FILTER_CUTOFF_HZ.0,
                        ranges::FILTER_CUTOFF_HZ.1,
                        node,
                    )?;
                    range(
                        "resonance",
                        *resonance,
                        ranges::FILTER_RESONANCE.0,
                        ranges::FILTER_RESONANCE.1,
                        node,
                    )?;
                }
                PatchNode::Gain { level, .. } => range(
                    "level",
                    *level,
                    ranges::GAIN_LEVEL.0,
                    ranges::GAIN_LEVEL.1,
                    node,
                )?,
                PatchNode::Delay {
                    frames,
                    mix,
                    feedback,
                    ..
                } => {
                    if *frames < ranges::DELAY_FRAMES.0 || *frames > ranges::DELAY_FRAMES.1 {
                        return Err(format!(
                            "patch node `{}`: frames must be within {}..{} frames, got {frames}",
                            node.id(),
                            ranges::DELAY_FRAMES.0,
                            ranges::DELAY_FRAMES.1
                        ));
                    }

                    range("mix", *mix, ranges::DELAY_MIX.0, ranges::DELAY_MIX.1, node)?;
                    range(
                        "feedback",
                        *feedback,
                        ranges::DELAY_FEEDBACK.0,
                        ranges::DELAY_FEEDBACK.1,
                        node,
                    )?;
                }
                PatchNode::Mix { source, level, .. } => {
                    if !ids.contains(&source.as_str()) {
                        return Err(format!(
                            "patch node `{}`: mix source `{source}` must be an earlier node",
                            node.id()
                        ));
                    }

                    range(
                        "level",
                        *level,
                        ranges::MIX_LEVEL.0,
                        ranges::MIX_LEVEL.1,
                        node,
                    )?;
                }
                PatchNode::Distortion {
                    drive, tone, mix, ..
                } => {
                    range(
                        "drive",
                        *drive,
                        ranges::DISTORTION_DRIVE.0,
                        ranges::DISTORTION_DRIVE.1,
                        node,
                    )?;
                    range(
                        "tone",
                        *tone,
                        ranges::DISTORTION_TONE.0,
                        ranges::DISTORTION_TONE.1,
                        node,
                    )?;
                    range(
                        "mix",
                        *mix,
                        ranges::DISTORTION_MIX.0,
                        ranges::DISTORTION_MIX.1,
                        node,
                    )?;
                }
                PatchNode::Chorus {
                    rate_hz,
                    depth,
                    mix,
                    ..
                } => {
                    range(
                        "rateHz",
                        *rate_hz,
                        ranges::CHORUS_RATE_HZ.0,
                        ranges::CHORUS_RATE_HZ.1,
                        node,
                    )?;
                    range(
                        "depth",
                        *depth,
                        ranges::CHORUS_DEPTH.0,
                        ranges::CHORUS_DEPTH.1,
                        node,
                    )?;
                    range(
                        "mix",
                        *mix,
                        ranges::CHORUS_MIX.0,
                        ranges::CHORUS_MIX.1,
                        node,
                    )?;
                }
                PatchNode::Reverb {
                    room, damp, mix, ..
                } => {
                    range(
                        "room",
                        *room,
                        ranges::REVERB_ROOM.0,
                        ranges::REVERB_ROOM.1,
                        node,
                    )?;
                    range(
                        "damp",
                        *damp,
                        ranges::REVERB_DAMP.0,
                        ranges::REVERB_DAMP.1,
                        node,
                    )?;
                    range(
                        "mix",
                        *mix,
                        ranges::REVERB_MIX.0,
                        ranges::REVERB_MIX.1,
                        node,
                    )?;
                }
                PatchNode::Env {
                    attack_s,
                    decay_s,
                    sustain,
                    release_s,
                    target,
                    amount,
                    ..
                } => {
                    range(
                        "attackS",
                        *attack_s,
                        ranges::ENV_TIME.0,
                        ranges::ENV_TIME.1,
                        node,
                    )?;
                    range(
                        "decayS",
                        *decay_s,
                        ranges::ENV_TIME.0,
                        ranges::ENV_TIME.1,
                        node,
                    )?;
                    range(
                        "sustain",
                        *sustain,
                        ranges::ENV_SUSTAIN.0,
                        ranges::ENV_SUSTAIN.1,
                        node,
                    )?;
                    range(
                        "releaseS",
                        *release_s,
                        ranges::ENV_TIME.0,
                        ranges::ENV_TIME.1,
                        node,
                    )?;
                    range(
                        "amount",
                        *amount,
                        ranges::MOD_AMOUNT.0,
                        ranges::MOD_AMOUNT.1,
                        node,
                    )?;

                    if *target == ModTarget::Amp {
                        amp_envs += 1;
                    }
                }
                PatchNode::Lfo {
                    rate_hz, amount, ..
                } => {
                    range(
                        "rateHz",
                        *rate_hz,
                        ranges::LFO_RATE_HZ.0,
                        ranges::LFO_RATE_HZ.1,
                        node,
                    )?;
                    range(
                        "amount",
                        *amount,
                        ranges::MOD_AMOUNT.0,
                        ranges::MOD_AMOUNT.1,
                        node,
                    )?;
                }
            }

            ids.push(node.id());
        }

        if sources == 0 {
            return Err("patch needs at least one osc, noise, zzfx or sample node".into());
        }

        if sources > MAX_PATCH_SOURCES {
            return Err(format!("patch holds more than {MAX_PATCH_SOURCES} sources"));
        }

        if amp_envs > 1 {
            return Err("patch may declare at most one amp envelope".into());
        }

        let cost = self.estimated_cost();

        if cost > MAX_PATCH_COST {
            return Err(format!(
                "patch cost estimate {cost} exceeds {MAX_PATCH_COST}"
            ));
        }

        self.validate_macros()?;
        self.validate_varies()?;

        Ok(())
    }

    pub fn estimated_cost(&self) -> usize {
        self.nodes
            .iter()
            .map(|node| match node {
                PatchNode::Osc { .. }
                | PatchNode::Noise { .. }
                | PatchNode::Sample { .. }
                | PatchNode::Gain { .. }
                | PatchNode::Mix { .. }
                | PatchNode::Env { .. }
                | PatchNode::Lfo { .. } => 1,
                PatchNode::Zzfx { .. }
                | PatchNode::Filter { .. }
                | PatchNode::Delay { .. }
                | PatchNode::Distortion { .. } => 2,
                PatchNode::Chorus { .. } => 3,
                PatchNode::Reverb { .. } => 4,
            })
            .sum()
    }
}

fn safe_identifier(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || byte == b'-'
                || byte == b'_'
                || byte == b'.'
        })
}

fn range(name: &str, value: f32, min: f32, max: f32, node: &PatchNode) -> Result<(), String> {
    if value.is_finite() && (min..=max).contains(&value) {
        return Ok(());
    }

    Err(format!(
        "patch node `{}`: {name} must be within {min}..{max}, got {value}",
        node.id()
    ))
}

fn int_range(name: &str, value: i32, min: i32, max: i32, node: &PatchNode) -> Result<(), String> {
    if (min..=max).contains(&value) {
        return Ok(());
    }

    Err(format!(
        "patch node `{}`: {name} must be within {min}..{max}, got {value}",
        node.id()
    ))
}

#[cfg(test)]
mod tests {
    use super::ranges;
    use crate::zzfx::zzfx_ranges;

    #[test]
    fn export_patch_ranges_fixture() {
        let fixture = serde_json::json!({
            "limits": {
                "maxNodes": super::MAX_PATCH_NODES,
                "maxSources": super::MAX_PATCH_SOURCES,
                "maxDelayFrames": ranges::DELAY_FRAMES.1,
            },
            "osc": {
                "level": ranges::OSC_LEVEL,
                "octave": ranges::OSC_OCTAVE,
                "semitone": ranges::OSC_SEMITONE,
                "fineCents": ranges::OSC_FINE_CENTS,
                "pulseWidth": ranges::OSC_PULSE_WIDTH,
            },
            "noise": { "level": ranges::NOISE_LEVEL },
            "sample": { "level": ranges::SAMPLE_LEVEL, "tuneCents": ranges::SAMPLE_TUNE_CENTS, "startS": ranges::SAMPLE_START_S },
            "filter": { "cutoffHz": ranges::FILTER_CUTOFF_HZ, "resonance": ranges::FILTER_RESONANCE },
            "gain": { "level": ranges::GAIN_LEVEL },
            "delay": { "frames": ranges::DELAY_FRAMES, "mix": ranges::DELAY_MIX, "feedback": ranges::DELAY_FEEDBACK },
            "mix": { "level": ranges::MIX_LEVEL },
            "env": {
                "attackS": ranges::ENV_TIME,
                "decayS": ranges::ENV_TIME,
                "sustain": ranges::ENV_SUSTAIN,
                "releaseS": ranges::ENV_TIME,
                "amount": ranges::MOD_AMOUNT,
            },
            "lfo": { "rateHz": ranges::LFO_RATE_HZ, "amount": ranges::MOD_AMOUNT },
            "distortion": {
                "drive": ranges::DISTORTION_DRIVE,
                "tone": ranges::DISTORTION_TONE,
                "mix": ranges::DISTORTION_MIX,
            },
            "chorus": {
                "rateHz": ranges::CHORUS_RATE_HZ,
                "depth": ranges::CHORUS_DEPTH,
                "mix": ranges::CHORUS_MIX,
            },
            "reverb": {
                "room": ranges::REVERB_ROOM,
                "damp": ranges::REVERB_DAMP,
                "mix": ranges::REVERB_MIX,
            },
            "zzfx": {
                "volume": zzfx_ranges::VOLUME,
                "randomness": zzfx_ranges::RANDOMNESS,
                "frequency": zzfx_ranges::FREQUENCY,
                "attack": zzfx_ranges::ATTACK,
                "sustain": zzfx_ranges::SUSTAIN,
                "release": zzfx_ranges::RELEASE,
                "shape": zzfx_ranges::SHAPE,
                "shapeCurve": zzfx_ranges::SHAPE_CURVE,
                "slide": zzfx_ranges::SLIDE,
                "deltaSlide": zzfx_ranges::DELTA_SLIDE,
                "pitchJump": zzfx_ranges::PITCH_JUMP,
                "pitchJumpTime": zzfx_ranges::PITCH_JUMP_TIME,
                "repeatTime": zzfx_ranges::REPEAT_TIME,
                "noise": zzfx_ranges::NOISE,
                "modulation": zzfx_ranges::MODULATION,
                "bitCrush": zzfx_ranges::BIT_CRUSH,
                "delay": zzfx_ranges::DELAY,
                "sustainVolume": zzfx_ranges::SUSTAIN_VOLUME,
                "decay": zzfx_ranges::DECAY,
                "tremolo": zzfx_ranges::TREMOLO,
            },
        });
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/Application/Audio/Config/patch-ranges.fixture.json");
        let text = format!(
            "{}\n",
            serde_json::to_string_pretty(&fixture).expect("fixture")
        );

        std::fs::write(&path, text).expect("write fixture");
    }
}
