use std::sync::Arc;

use rustysynth::{SoundFont, Synthesizer, SynthesizerSettings};

use crate::traits::{Instrument, SplitEvent, SplitEventKind};

use super::{SoundFontParams, DRUM_BANK};

const SYNTH_BLOCK: usize = 32;
const POLYPHONY: usize = 96;
const CHUNK: usize = 256;
const BEND_RANGE_SEMITONES: f32 = 12.0;
const MELODIC_CHANNEL: i32 = 0;
const DRUM_CHANNEL: i32 = 9;
const FORWARDED_CONTROLLERS: [u8; 4] = [1, 7, 11, 64];
const SILENT_PEAK: f32 = 1.0e-5;
const SILENT_FRAMES: usize = 4_800;

pub struct SoundFontInstrument {
    synth: Synthesizer,
    channel: i32,
    bank: u16,
    program: u8,
    gain: f32,
    left: [f32; CHUNK],
    right: [f32; CHUNK],
    held: [u8; 128],
    quiet_frames: usize,
}

impl SoundFontInstrument {
    pub fn new(
        bank: &Arc<SoundFont>,
        params: &SoundFontParams,
        gain_db: f32,
        sample_rate: f32,
    ) -> Result<Self, String> {
        let has_preset = bank.get_presets().iter().any(|preset| {
            preset.get_bank_number() == i32::from(params.bank)
                && preset.get_patch_number() == i32::from(params.program)
        });

        if !has_preset {
            return Err(format!(
                "SoundFont `{}` has no preset {}:{}",
                params.path, params.bank, params.program
            ));
        }

        let mut settings = SynthesizerSettings::new(sample_rate as i32);

        settings.block_size = SYNTH_BLOCK;
        settings.maximum_polyphony = POLYPHONY;
        settings.enable_reverb_and_chorus = false;

        let synth = Synthesizer::new(bank, &settings)
            .map_err(|error| format!("cannot start the SoundFont synthesizer: {error}"))?;
        let channel = if params.bank >= DRUM_BANK {
            DRUM_CHANNEL
        } else {
            MELODIC_CHANNEL
        };
        let mut instrument = Self {
            synth,
            channel,
            bank: params.bank,
            program: params.program,
            gain: crate::dsp::gain_from_db(gain_db),
            left: [0.0; CHUNK],
            right: [0.0; CHUNK],
            held: [0; 128],
            quiet_frames: SILENT_FRAMES,
        };

        instrument.select_preset();

        Ok(instrument)
    }

    // A reset clears bank, program and bend range, so this runs again after every reset.
    fn select_preset(&mut self) {
        // The drum channel adds 128 to the selected bank by itself.
        let bank = if self.channel == DRUM_CHANNEL {
            self.bank - DRUM_BANK
        } else {
            self.bank
        };

        self.controller(0, i32::from(bank));
        self.synth
            .process_midi_message(self.channel, 0xC0, i32::from(self.program), 0);
        self.controller(101, 0);
        self.controller(100, 0);
        self.controller(6, BEND_RANGE_SEMITONES as i32);
        self.controller(38, 0);
        self.controller(101, 127);
        self.controller(100, 127);
    }

    fn controller(&mut self, number: i32, value: i32) {
        self.synth
            .process_midi_message(self.channel, 0xB0, number, value);
    }

    fn apply(&mut self, event: SplitEventKind) {
        match event {
            SplitEventKind::NoteOn {
                pitch, velocity, ..
            } => {
                let key = usize::from(pitch.min(127));

                if self.held[key] > 0 {
                    self.synth.note_off(self.channel, i32::from(pitch));
                }

                self.held[key] = self.held[key].saturating_add(1);
                self.synth
                    .note_on(self.channel, i32::from(pitch), i32::from(velocity.max(1)));
            }
            SplitEventKind::NoteOff { pitch, .. } => {
                let key = usize::from(pitch.min(127));

                if self.held[key] == 0 {
                    return;
                }

                self.held[key] -= 1;

                if self.held[key] == 0 {
                    self.synth.note_off(self.channel, i32::from(pitch));
                }
            }
            SplitEventKind::Control { controller, value } => {
                if FORWARDED_CONTROLLERS.contains(&controller) {
                    self.controller(i32::from(controller), i32::from(value.min(127)));
                }
            }
            SplitEventKind::PitchBend { semitones } => {
                let wheel = (8_192.0 + semitones / BEND_RANGE_SEMITONES * 8_192.0)
                    .clamp(0.0, 16_383.0) as i32;

                self.synth
                    .process_midi_message(self.channel, 0xE0, wheel & 0x7F, wheel >> 7);
            }
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn render_span(&mut self, out: &mut [f32]) {
        for chunk in out.chunks_mut(CHUNK * 2) {
            let frames = chunk.len() / 2;
            let left = &mut self.left[..frames];
            let right = &mut self.right[..frames];
            let mut peak = 0.0f32;

            self.synth.render(left, right);

            for (index, frame) in chunk.chunks_exact_mut(2).enumerate() {
                frame[0] = left[index] * self.gain;
                frame[1] = right[index] * self.gain;
                peak = peak.max(frame[0].abs()).max(frame[1].abs());
            }

            self.quiet_frames = if peak > SILENT_PEAK {
                0
            } else {
                self.quiet_frames.saturating_add(frames)
            };
        }
    }
}

impl Instrument for SoundFontInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0;

        for event in events {
            let at = event.frame.min(frames);

            if at > cursor {
                self.render_span(&mut out[cursor * 2..at * 2]);
                cursor = at;
            }

            self.apply(event.kind);
        }

        if frames > cursor {
            self.render_span(&mut out[cursor * 2..frames * 2]);
        }
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.apply(event);
    }

    fn reset(&mut self) {
        self.synth.reset();
        self.held = [0; 128];
        self.quiet_frames = SILENT_FRAMES;
        self.select_preset();
    }

    fn is_active(&self) -> bool {
        self.held.iter().any(|count| *count > 0) || self.quiet_frames < SILENT_FRAMES
    }
}
