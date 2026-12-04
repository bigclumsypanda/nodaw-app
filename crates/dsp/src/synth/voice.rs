use super::ladder::Ladder;
use super::osc::PolyBlepOsc;
use super::params::{SynthFilterMode, SynthParams};
use crate::dsp::envelope::Stage;
use crate::dsp::glide::PitchGlide;
use crate::dsp::{flush_denormal, Adsr, Noise, Svf};

pub(crate) const MAX_SYNTH_VOICES: usize = 16;
const VOICE_CEILING: f32 = 4.0;

#[inline(always)]
pub(crate) fn note_frequency(note: f32, bend_semitones: f32) -> f32 {
    440.0 * libm::exp2f((note + bend_semitones - 69.0) / 12.0)
}

struct Partial {
    osc: PolyBlepOsc,
    osc_index: usize,
    detune_cents: f32,
    gain_l: f32,
    gain_r: f32,
}

pub(crate) struct SynthVoice {
    partials: Vec<Partial>,
    sub: PolyBlepOsc,
    noise: Noise,
    filter_l: Svf,
    filter_r: Svf,
    ladder: Option<Ladder>,
    amp_env: Adsr,
    filter_env: Adsr,
    note: u8,
    note_id: u64,
    age: u64,
    velocity: f32,
    bend: f32,
    pitch: PitchGlide,
    sample_rate: f32,
    active: bool,
    pending_release: bool,
}

impl SynthVoice {
    pub(crate) fn new(params: &SynthParams, sample_rate: f32, seed: u64) -> Self {
        let unison = params.unison.clamp(1, super::params::MAX_UNISON) as usize;
        let mut partials = Vec::with_capacity(unison * 2);

        for osc_index in 0..2 {
            let osc = if osc_index == 0 {
                &params.osc1
            } else {
                &params.osc2
            };
            let level = osc.level / (unison as f32).sqrt();

            for layer in 0..unison {
                let position = if unison == 1 {
                    0.0
                } else {
                    (layer as f32 / (unison - 1) as f32) * 2.0 - 1.0
                };
                let position = position * params.spread;
                let angle = (position + 1.0) * core::f32::consts::FRAC_PI_4;

                partials.push(Partial {
                    osc: PolyBlepOsc::new(
                        sample_rate,
                        osc.waveform,
                        seed ^ ((osc_index * 31 + layer) as u64 + 1),
                    ),
                    osc_index,
                    detune_cents: position * params.detune_cents,
                    gain_l: libm::cosf(angle) * level,
                    gain_r: libm::sinf(angle) * level,
                });
            }
        }

        let mut amp_env = Adsr::new(sample_rate);
        amp_env.set_times(
            params.amp_env.attack_s,
            params.amp_env.decay_s,
            params.amp_env.sustain,
            params.amp_env.release_s,
        );
        let mut filter_env = Adsr::new(sample_rate);
        filter_env.set_times(
            params.filter_env.attack_s,
            params.filter_env.decay_s,
            params.filter_env.sustain,
            params.filter_env.release_s,
        );

        Self {
            partials,
            sub: PolyBlepOsc::new(sample_rate, super::osc::OscWaveform::Sine, seed ^ 0x5eed),
            noise: Noise::new(seed ^ 0xa11e),
            filter_l: Svf::new(params.filter.cutoff_hz, params.filter.resonance),
            filter_r: Svf::new(params.filter.cutoff_hz, params.filter.resonance),
            ladder: (params.filter.mode == Some(SynthFilterMode::Ladder))
                .then(|| Ladder::new(params.filter.resonance, sample_rate)),
            amp_env,
            filter_env,
            note: 60,
            note_id: 0,
            age: 0,
            velocity: 1.0,
            bend: 0.0,
            pitch: PitchGlide::new(60.0),
            sample_rate,
            active: false,
            pending_release: false,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn note_on(
        &mut self,
        note: u8,
        id: u64,
        velocity: u8,
        bend: f32,
        age: u64,
        glide: Option<f32>,
        retrigger: bool,
    ) {
        match glide {
            Some(seconds) => self.pitch.slide(note as f32, seconds, self.sample_rate),
            None => self.pitch.jump(note as f32),
        }

        self.note = note;
        self.note_id = id;
        self.age = age;
        self.velocity = (velocity as f32 / 127.0).clamp(0.0, 1.0);
        self.bend = bend;
        self.active = true;
        self.pending_release = false;

        if retrigger {
            self.amp_env.kill();
            self.amp_env.note_on(1.0);
            self.filter_env.kill();
            self.filter_env.note_on(1.0);
            self.reset_filter();

            for partial in &mut self.partials {
                partial.osc.reset();
            }

            self.sub.reset();
        }
    }

    pub(crate) fn set_bend(&mut self, semitones: f32) {
        self.bend = semitones;
    }

    pub(crate) fn note_off(&mut self) {
        if self.amp_env.is_active() {
            self.pending_release = true;
        }
    }

    pub(crate) fn release_sustained(&mut self) {
        if self.pending_release {
            self.pending_release = false;
            self.amp_env.note_off();
        }
    }

    pub(crate) fn kill(&mut self) {
        self.amp_env.kill();
        self.pending_release = false;
        self.active = false;
    }

    fn reset_filter(&mut self) {
        self.filter_l.reset();
        self.filter_r.reset();

        if let Some(ladder) = &mut self.ladder {
            ladder.reset();
        }
    }

    pub(crate) fn silence(&mut self) {
        self.kill();
        self.reset_filter();
        self.pitch.jump(self.note as f32);
    }

    pub(crate) fn is_active(&self) -> bool {
        self.active
    }

    pub(crate) fn is_held(&self) -> bool {
        self.active && !self.pending_release && self.amp_env.stage() != Stage::Release
    }

    pub(crate) fn age(&self) -> u64 {
        self.age
    }

    pub(crate) fn note_id(&self) -> u64 {
        self.note_id
    }

    pub(crate) fn note(&self) -> u8 {
        self.note
    }

    #[inline(always)]
    pub(crate) fn next(
        &mut self,
        sample_rate: f32,
        params: &SynthParams,
        cutoff_base: f32,
        lfo_value: f32,
        wheel_vibrato: f32,
        expression: f32,
    ) -> (f32, f32) {
        if !self.active {
            return (0.0, 0.0);
        }

        let pitch = self.pitch.tick() + self.bend;

        let vibrato = params.lfo.pitch_semitones * lfo_value + wheel_vibrato;
        let frequency = note_frequency(pitch, vibrato);
        let mut left = 0.0f32;
        let mut right = 0.0f32;

        for partial in &mut self.partials {
            let osc = if partial.osc_index == 0 {
                &params.osc1
            } else {
                &params.osc2
            };
            let semitones = osc.octave as f32 * 12.0
                + osc.semitone as f32
                + (osc.fine_cents + partial.detune_cents) / 100.0;

            partial.osc.set_pulse_width(osc.pulse_width);
            partial
                .osc
                .set_frequency(frequency * libm::exp2f(semitones / 12.0));

            let value = partial.osc.next();

            left += value * partial.gain_l;
            right += value * partial.gain_r;
        }

        if params.sub_level > 0.0 {
            self.sub
                .set_frequency(note_frequency(pitch, vibrato - 12.0));
            let value = self.sub.next() * params.sub_level;

            left += value;
            right += value;
        }

        if params.noise_level > 0.0 {
            let value = self.noise.next_f32() * params.noise_level;

            left += value;
            right += value;
        }

        let filter_env = self.filter_env.tick();
        let velocity = self.velocity;
        let cutoff = cutoff_base
            * libm::exp2f(params.filter.key_track * (self.note as f32 - 60.0) / 12.0)
            * libm::exp2f(params.filter.env_amount * params.filter.env_octaves * filter_env)
            * libm::exp2f(lfo_value * params.lfo.filter_amount * 2.0)
            * libm::exp2f(params.velocity_filter * (velocity - 0.75) * 2.0);
        let cutoff = cutoff.clamp(20.0, 20_000.0);

        let (low_l, low_r) = match &mut self.ladder {
            Some(ladder) => ladder.next(left, right, cutoff),
            None => {
                self.filter_l.set_cutoff(cutoff);
                self.filter_r.set_cutoff(cutoff);

                let (low_l, _, _) = self.filter_l.next_outputs(sample_rate, left);
                let (low_r, _, _) = self.filter_r.next_outputs(sample_rate, right);

                (low_l, low_r)
            }
        };
        let amp = self.amp_env.tick()
            * (1.0 - params.velocity_amp + params.velocity_amp * velocity)
            * expression;

        if !self.amp_env.is_active() {
            self.active = false;
        }

        (
            flush_denormal((low_l * amp).clamp(-VOICE_CEILING, VOICE_CEILING)),
            flush_denormal((low_r * amp).clamp(-VOICE_CEILING, VOICE_CEILING)),
        )
    }
}
