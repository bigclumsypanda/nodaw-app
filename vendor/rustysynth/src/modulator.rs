#![allow(dead_code)]

// NoDAW addition (see NODAW.txt): SoundFont 2.04 modulators, section 8.2.
// Upstream RustySynth discards the pmod/imod chunks, so banks that program
// their velocity response with modulators (MuseScore_General opens the piano
// filter this way) render muffled. Modulators whose sources are known at
// note-on (velocity, key, none) are evaluated once per voice; controller,
// pressure and pitch-wheel sources stay with the synthesizer's built-in
// channel handling.

use std::io::Read;

use crate::binary_reader::BinaryReader;
use crate::error::SoundFontError;
use crate::generator_type::GeneratorType;

const SOURCE_NONE: u16 = 0;
const SOURCE_VELOCITY: u16 = 2;
const SOURCE_KEY: u16 = 3;
const LINK_FLAG: u16 = 0x8000;
const TRANSFORM_ABSOLUTE: u16 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub(crate) struct Modulator {
    pub(crate) source: u16,
    pub(crate) destination: u16,
    pub(crate) amount: i16,
    pub(crate) amount_source: u16,
    pub(crate) transform: u16,
}

impl Modulator {
    /// The default modulators the synthesizer applies itself unless a bank
    /// overrides them (section 8.4): velocity to attenuation (960 cB, concave)
    /// and velocity to filter cutoff (−2400 cents, linear).
    pub(crate) const DEFAULTS: [Modulator; 2] = [
        Modulator {
            source: 0x0502,
            destination: GeneratorType::INITIAL_ATTENUATION,
            amount: 960,
            amount_source: 0,
            transform: 0,
        },
        Modulator {
            source: 0x0102,
            destination: GeneratorType::INITIAL_FILTER_CUTOFF_FREQUENCY,
            amount: -2400,
            amount_source: 0,
            transform: 0,
        },
    ];

    fn new<R: Read>(reader: &mut R) -> Result<Self, SoundFontError> {
        let source = BinaryReader::read_u16(reader)?;
        let destination = BinaryReader::read_u16(reader)?;
        let amount = BinaryReader::read_i16(reader)?;
        let amount_source = BinaryReader::read_u16(reader)?;
        let transform = BinaryReader::read_u16(reader)?;

        Ok(Self {
            source,
            destination,
            amount,
            amount_source,
            transform,
        })
    }

    pub(crate) fn read_from_chunk<R: Read>(
        reader: &mut R,
        size: usize,
    ) -> Result<Vec<Modulator>, SoundFontError> {
        if !size.is_multiple_of(10) {
            return Err(SoundFontError::InvalidModulatorList);
        }

        let count = size / 10;
        let mut modulators: Vec<Modulator> = Vec::with_capacity(count);

        for _i in 0..count {
            modulators.push(Modulator::new(reader)?);
        }

        // The last one is the terminator.
        modulators.pop();

        Ok(modulators)
    }

    /// Two modulators are identical when they would modulate the same thing
    /// the same way (section 9.5.1); the later one replaces the earlier.
    pub(crate) fn is_identical(&self, other: &Modulator) -> bool {
        self.source == other.source
            && self.destination == other.destination
            && self.amount_source == other.amount_source
            && self.transform == other.transform
    }

    /// Adds `overrides` to `list`, replacing identical entries (zone merging).
    pub(crate) fn merge(list: &mut Vec<Modulator>, overrides: &[Modulator]) {
        for modulator in overrides {
            match list
                .iter_mut()
                .find(|existing| existing.is_identical(modulator))
            {
                Some(existing) => *existing = *modulator,
                None => list.push(*modulator),
            }
        }
    }

    /// The generator this modulator adds to, unless it feeds another
    /// modulator (linked modulators are not supported).
    pub(crate) fn target(&self) -> Option<usize> {
        if self.destination & LINK_FLAG != 0 {
            return None;
        }

        let index = self.destination as usize;

        (index < GeneratorType::COUNT).then_some(index)
    }

    /// The amount this modulator adds to its generator for a note, or `None`
    /// when a source is only known after note-on.
    pub(crate) fn value(&self, key: i32, velocity: i32) -> Option<f32> {
        let source = Modulator::source_value(self.source, key, velocity)?;
        let amount_source = Modulator::source_value(self.amount_source, key, velocity)?;
        let value = self.amount as f32 * source * amount_source;

        if self.transform == TRANSFORM_ABSOLUTE {
            return Some(value.abs());
        }

        Some(value)
    }

    /// A source mapped to 0..1 (unipolar) or −1..1 (bipolar).
    fn source_value(source: u16, key: i32, velocity: i32) -> Option<f32> {
        let controller = source & 0x80 != 0;
        let index = source & 0x7F;

        if controller {
            return None;
        }

        let raw = match index {
            SOURCE_NONE => return Some(1_f32),
            SOURCE_VELOCITY => velocity,
            SOURCE_KEY => key,
            _ => return None,
        };
        let mut x = raw.clamp(0, 127) as f32 / 127_f32;

        if source & 0x0100 != 0 {
            x = 1_f32 - x;
        }

        let curve = source >> 10;

        if source & 0x0200 == 0 {
            return Some(Modulator::curve(curve, x));
        }

        if x >= 0.5_f32 {
            Some(Modulator::curve(curve, 2_f32 * x - 1_f32))
        } else {
            Some(-Modulator::curve(curve, 1_f32 - 2_f32 * x))
        }
    }

    /// Linear, concave, convex and switch curves on 0..1.
    fn curve(curve: u16, x: f32) -> f32 {
        let y = match curve {
            1 => Modulator::concave(x),
            2 => 1_f32 - Modulator::concave(1_f32 - x),
            3 => {
                if x >= 0.5_f32 {
                    1_f32
                } else {
                    0_f32
                }
            }
            _ => x,
        };

        y.clamp(0_f32, 1_f32)
    }

    /// −(40/96)·log10(1 − x): 96 dB of attenuation mapped onto 0..1.
    fn concave(x: f32) -> f32 {
        if x >= 1_f32 {
            return 1_f32;
        }

        -(40_f32 / 96_f32) * libm::log10f(1_f32 - x)
    }
}
