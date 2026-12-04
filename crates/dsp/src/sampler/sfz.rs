use std::fmt;
use std::path::{Component, Path, PathBuf};

use crate::instruments::EnvelopeParams;

pub const MAX_SFZ_BYTES: usize = 1_048_576;
pub const MAX_SFZ_REGIONS: usize = 512;
pub const MAX_SAMPLE_PATH_BYTES: usize = 640;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Trigger {
    Attack,
    Release,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum LoopMode {
    NoLoop,
    OneShot,
    Continuous,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SfzRegion {
    pub sample: String,
    pub lokey: u8,
    pub hikey: u8,
    pub pitch_keycenter: u8,
    pub lovel: u8,
    pub hivel: u8,
    pub seq_length: u32,
    pub seq_position: u32,
    pub trigger: Trigger,
    pub loop_mode: LoopMode,
    pub loop_start: u32,
    pub loop_end: u32,
    pub ampeg: EnvelopeParams,
    pub tune: f32,
    pub transpose: i32,
    pub volume_db: f32,
    pub pan: f32,
    pub group: u32,
    pub off_by: u32,
    pub amp_veltrack: f32,
    pub pitch_keytrack: f32,
    pub offset: u32,
    pub sw_last: Option<u8>,
    pub sw_lokey: u8,
    pub sw_hikey: u8,
    pub line: usize,
}

impl SfzRegion {
    fn defaults() -> Self {
        Self {
            sample: String::new(),
            lokey: 0,
            hikey: 127,
            pitch_keycenter: 60,
            lovel: 0,
            hivel: 127,
            seq_length: 1,
            seq_position: 1,
            trigger: Trigger::Attack,
            loop_mode: LoopMode::NoLoop,
            loop_start: 0,
            loop_end: 0,
            ampeg: EnvelopeParams {
                attack_s: 0.001,
                decay_s: 0.001,
                sustain: 1.0,
                release_s: 0.05,
            },
            tune: 0.0,
            transpose: 0,
            volume_db: 0.0,
            pan: 0.0,
            group: 0,
            off_by: 0,
            amp_veltrack: 1.0,
            pitch_keytrack: 100.0,
            offset: 0,
            sw_last: None,
            sw_lokey: 0,
            sw_hikey: 127,
            line: 0,
        }
    }

    pub fn matches(&self, note: u8, velocity: u8) -> bool {
        self.lokey <= note && note <= self.hikey && self.lovel <= velocity && velocity <= self.hivel
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SfzError {
    pub line: usize,
    pub message: String,
}

impl SfzError {
    fn new(line: usize, message: impl Into<String>) -> Self {
        Self {
            line,
            message: message.into(),
        }
    }
}

impl fmt::Display for SfzError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.line == 0 {
            return write!(formatter, "{}", self.message);
        }

        write!(formatter, "line {}: {}", self.line, self.message)
    }
}

impl std::error::Error for SfzError {}

pub fn parse_sfz(text: &str) -> Result<Vec<SfzRegion>, SfzError> {
    if text.len() > MAX_SFZ_BYTES {
        return Err(SfzError::new(
            0,
            format!("sfz is larger than {MAX_SFZ_BYTES} bytes"),
        ));
    }

    let mut regions = Vec::new();
    let mut current: Option<SfzRegion> = None;

    for (index, raw_line) in text.lines().enumerate() {
        let line_number = index + 1;
        let line = raw_line.split("//").next().unwrap_or("").trim();

        if line.is_empty() {
            continue;
        }

        let mut rest = line;

        if rest.starts_with('<') {
            let Some(end) = rest.find('>') else {
                return Err(SfzError::new(line_number, "unterminated SFZ header"));
            };
            let header = rest[1..end].trim().to_string();

            rest = rest[end + 1..].trim();

            if header.eq_ignore_ascii_case("region") {
                if let Some(region) = current.take() {
                    finish_region(region, &mut regions, line_number)?;
                }

                current = Some(SfzRegion::defaults());
            } else {
                return Err(SfzError::new(
                    line_number,
                    format!(
                        "unsupported SFZ header `<{header}>` (v1 subset accepts `<region>` only)"
                    ),
                ));
            }
        }

        if rest.is_empty() {
            continue;
        }

        let Some(region) = current.as_mut() else {
            return Err(SfzError::new(
                line_number,
                "opcode outside a `<region>` header",
            ));
        };

        for token in rest.split_whitespace() {
            let Some((opcode, value)) = token.split_once('=') else {
                return Err(SfzError::new(
                    line_number,
                    format!("expected `opcode=value`, got `{token}`"),
                ));
            };

            apply_opcode(region, opcode, value, line_number)?;
        }

        region.line = line_number;
    }

    if let Some(region) = current.take() {
        finish_region(region, &mut regions, 0)?;
    }

    if regions.is_empty() {
        return Err(SfzError::new(0, "sfz declares no regions"));
    }

    if regions.len() > MAX_SFZ_REGIONS {
        return Err(SfzError::new(
            0,
            format!("sfz declares more than {MAX_SFZ_REGIONS} regions"),
        ));
    }

    Ok(regions)
}

fn finish_region(
    region: SfzRegion,
    regions: &mut Vec<SfzRegion>,
    line: usize,
) -> Result<(), SfzError> {
    if region.sample.is_empty() {
        return Err(SfzError::new(line, "region has no `sample=`"));
    }

    validate_sample_path(&region.sample).map_err(|message| SfzError::new(region.line, message))?;

    if region.lokey > region.hikey {
        return Err(SfzError::new(region.line, "lokey must not be above hikey"));
    }

    if region.lovel > region.hivel {
        return Err(SfzError::new(region.line, "lovel must not be above hivel"));
    }

    if region.seq_length == 0 || region.seq_position == 0 || region.seq_position > region.seq_length
    {
        return Err(SfzError::new(
            region.line,
            "seq_position must be within 1..=seq_length",
        ));
    }

    if region.loop_mode == LoopMode::Continuous && region.loop_end <= region.loop_start {
        return Err(SfzError::new(
            region.line,
            "loop_end must be after loop_start for loop_continuous",
        ));
    }

    regions.push(region);

    Ok(())
}

pub fn validate_sample_path(path: &str) -> Result<(), String> {
    if path.is_empty() || path.len() > MAX_SAMPLE_PATH_BYTES {
        return Err(format!(
            "sample path must be 1..{MAX_SAMPLE_PATH_BYTES} bytes"
        ));
    }

    let candidate = Path::new(path);

    if candidate.is_absolute() {
        return Err("sample paths must be relative to the sfz file".into());
    }

    for component in candidate.components() {
        match component {
            Component::Normal(_) => {}
            Component::CurDir => {}
            _ => return Err("sample paths must not contain `..`, roots or prefixes".into()),
        }
    }

    Ok(())
}

pub fn resolve_sample(sfz_path: &Path, sample: &str) -> Result<PathBuf, String> {
    validate_sample_path(sample)?;

    let base = sfz_path.parent().unwrap_or_else(|| Path::new("."));

    Ok(base.join(sample))
}

fn apply_opcode(
    region: &mut SfzRegion,
    opcode: &str,
    value: &str,
    line: usize,
) -> Result<(), SfzError> {
    let lower = opcode.to_ascii_lowercase();
    let number = || -> Result<f32, SfzError> {
        value
            .parse::<f32>()
            .map_err(|_| SfzError::new(line, format!("{opcode}={value} is not a number")))
    };
    let integer = || -> Result<i64, SfzError> {
        value
            .parse::<i64>()
            .map_err(|_| SfzError::new(line, format!("{opcode}={value} is not a whole number")))
    };
    let midi = || -> Result<u8, SfzError> {
        let parsed = integer()?;

        if !(0..=127).contains(&parsed) {
            return Err(SfzError::new(
                line,
                format!("{opcode} must be within 0..127"),
            ));
        }

        Ok(parsed as u8)
    };

    match lower.as_str() {
        "sample" => {
            region.sample = value.to_string();
        }
        "lokey" => region.lokey = midi()?,
        "hikey" => region.hikey = midi()?,
        "key" => {
            let key = midi()?;

            region.lokey = key;
            region.hikey = key;
            region.pitch_keycenter = key;
        }
        "pitch_keycenter" => region.pitch_keycenter = midi()?,
        "lovel" => region.lovel = midi()?,
        "hivel" => region.hivel = midi()?,
        "seq_length" => region.seq_length = integer()?.clamp(0, 64) as u32,
        "seq_position" => region.seq_position = integer()?.clamp(0, 64) as u32,
        "trigger" => {
            region.trigger = match value.to_ascii_lowercase().as_str() {
                "attack" => Trigger::Attack,
                "release" => Trigger::Release,
                other => {
                    return Err(SfzError::new(
                        line,
                        format!("trigger must be `attack` or `release`, got `{other}`"),
                    ))
                }
            };
        }
        "loop_mode" => {
            region.loop_mode = match value.to_ascii_lowercase().as_str() {
                "no_loop" => LoopMode::NoLoop,
                "one_shot" => LoopMode::OneShot,
                "loop_continuous" => LoopMode::Continuous,
                other => {
                    return Err(SfzError::new(
                        line,
                        format!("loop_mode `{other}` is outside the v1 subset"),
                    ))
                }
            };
        }
        "loop_start" => region.loop_start = integer()?.max(0) as u32,
        "loop_end" => region.loop_end = integer()?.max(0) as u32,
        "ampeg_attack" => region.ampeg.attack_s = number()?.max(0.0),
        "ampeg_decay" => region.ampeg.decay_s = number()?.max(0.0),
        "ampeg_sustain" => region.ampeg.sustain = number()?.clamp(0.0, 1.0),
        "ampeg_release" => region.ampeg.release_s = number()?.max(0.0),
        "tune" => region.tune = number()?.clamp(-100.0, 100.0),
        "transpose" => region.transpose = integer()?.clamp(-24, 24) as i32,
        "volume" => region.volume_db = number()?.clamp(-60.0, 12.0),
        "pan" => region.pan = number()?.clamp(-1.0, 1.0),
        "group" => region.group = integer()?.max(0) as u32,
        "off_by" => region.off_by = integer()?.max(0) as u32,
        "amp_veltrack" => region.amp_veltrack = number()?.clamp(0.0, 1.0),
        "pitch_keytrack" => region.pitch_keytrack = number()?.clamp(-1200.0, 1200.0),
        "offset" => region.offset = integer()?.max(0) as u32,
        "sw_last" => region.sw_last = Some(midi()?),
        "sw_lokey" => region.sw_lokey = midi()?,
        "sw_hikey" => region.sw_hikey = midi()?,
        other => {
            return Err(SfzError::new(
                line,
                format!("unsupported opcode `{other}` (v1 SFZ subset)"),
            ))
        }
    }

    Ok(())
}
