use crate::plan::Articulation;
use crate::traits::{Instrument, SplitEvent, SplitEventKind};

pub const PROBE_GAIN_DB: f32 = -24.0;
pub const MELODIC_PITCHES: [u8; 6] = [36, 48, 60, 72, 84, 96];
pub const DRUM_PITCHES: [u8; 14] = [36, 38, 40, 41, 42, 43, 44, 45, 46, 47, 48, 50, 49, 51];
const PROBE_BLOCKS: usize = 375;
const GAIN_RANGE_DB: (f32, f32) = (-24.0, 36.0);

#[derive(Debug, Clone, Copy)]
pub struct NoteProbe {
    pub midi: u8,
    pub peak: f32,
    pub rms: f64,
}

#[derive(Debug, Clone)]
pub struct ReferenceLevel {
    pub peak: f32,
    pub probes: Vec<NoteProbe>,
}

impl ReferenceLevel {
    pub fn measure(voice: &mut dyn Instrument, pitches: &[u8]) -> Result<Self, String> {
        let undo_probe = libm::powf(10.0, -PROBE_GAIN_DB / 20.0);
        let mut probes = Vec::with_capacity(pitches.len());
        let mut peak = 0.0f32;

        for &pitch in pitches {
            let event = SplitEvent {
                frame: 0,
                kind: SplitEventKind::NoteOn {
                    id: 1,
                    pitch,
                    velocity: 100,
                    articulation: Articulation::Normal,
                    glide: false,
                },
            };
            let mut block = [0.0f32; 512];
            let mut note_peak = 0.0f32;
            let mut energy = 0.0f64;

            voice.reset();

            for index in 0..PROBE_BLOCKS {
                let events = if index == 0 {
                    std::slice::from_ref(&event)
                } else {
                    &[]
                };

                voice.render(events, &mut block, 48_000.0);

                for &sample in &block {
                    if !sample.is_finite() {
                        return Err(format!("non-finite sample at MIDI {pitch}"));
                    }

                    note_peak = note_peak.max(sample.abs());
                    energy += f64::from(sample) * f64::from(sample);
                }
            }

            let raw_peak = note_peak * undo_probe;

            peak = peak.max(raw_peak);
            probes.push(NoteProbe {
                midi: pitch,
                peak: raw_peak,
                rms: libm::sqrt(energy / (PROBE_BLOCKS * 512) as f64) * f64::from(undo_probe),
            });
        }

        if peak < 0.000_01 {
            return Err("all reference notes are silent".into());
        }

        Ok(Self { peak, probes })
    }

    pub fn gain_db(&self) -> f32 {
        let gain = (-20.0 * libm::log10f(self.peak)).clamp(GAIN_RANGE_DB.0, GAIN_RANGE_DB.1);

        libm::roundf(gain * 10.0) / 10.0
    }
}
