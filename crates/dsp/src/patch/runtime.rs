use std::sync::Arc;

use crate::dsp::envelope::Stage;
use crate::dsp::glide::PitchGlide;
use crate::dsp::{flush_denormal, Adsr, Noise, Svf};
use crate::sampler::wav::SampleData;
use crate::synth::lfo::Lfo;
use crate::synth::osc::PolyBlepOsc;
use crate::synth::voice::note_frequency;
use crate::zzfx::{splitmix_unit, ZzfxSynth};

use super::effects::{Chorus, Distortion, Reverb};
use super::params::{FilterMode, ModTarget, PatchNode, PatchParams};
use super::sample_source::SampleSource;

const VOICE_CEILING: f32 = 4.0;

#[allow(clippy::large_enum_variant)]
enum RuntimeNode {
    Osc {
        osc: PolyBlepOsc,
        level: f32,
        octave: i8,
        semitone: i8,
        fine_cents: f32,
        pulse_width: f32,
    },
    Noise {
        noise: Noise,
        level: f32,
    },
    Zzfx {
        synth: ZzfxSynth,
        rng: u64,
    },
    Sample(SampleSource),
    Filter {
        filter: Svf,
        mode: FilterMode,
        base_cutoff: f32,
        base_resonance: f32,
    },
    Gain {
        level: f32,
    },
    Delay {
        buffer: Vec<f32>,
        index: usize,
        mix: f32,
        feedback: f32,
    },
    Mix {
        source_index: usize,
        level: f32,
    },
    Distortion {
        distortion: Distortion,
        base_drive: f32,
    },
    Chorus {
        chorus: Chorus,
        base_depth: f32,
    },
    Reverb {
        reverb: Reverb,
        base_mix: f32,
    },
    Env {
        env: Adsr,
        target: ModTarget,
        amount: f32,
        value: f32,
    },
    Lfo {
        lfo: Lfo,
        target: ModTarget,
        amount: f32,
        value: f32,
    },
}

pub(crate) struct PatchVoice {
    nodes: Vec<RuntimeNode>,
    node_outputs: Vec<f32>,
    amp_index: Option<usize>,
    first_distortion: Option<usize>,
    first_chorus: Option<usize>,
    first_reverb: Option<usize>,
    note: u8,
    note_id: u64,
    age: u64,
    velocity: f32,
    bend: f32,
    pitch: PitchGlide,
    active: bool,
    pending_release: bool,
    sample_rate: f32,
}

impl PatchVoice {
    pub(crate) fn new(
        params: &PatchParams,
        samples: &[Option<Arc<SampleData>>],
        sample_rate: f32,
        seed: u64,
    ) -> Self {
        let mut nodes = Vec::with_capacity(params.nodes.len() + 1);
        let node_outputs = vec![0.0f32; params.nodes.len() + 1];
        let mut amp_index: Option<usize> = None;

        for (index, node) in params.nodes.iter().enumerate() {
            let runtime = match node {
                PatchNode::Osc {
                    waveform,
                    level,
                    octave,
                    semitone,
                    fine_cents,
                    pulse_width,
                    ..
                } => RuntimeNode::Osc {
                    osc: PolyBlepOsc::new(sample_rate, *waveform, seed ^ index as u64),
                    level: *level,
                    octave: *octave,
                    semitone: *semitone,
                    fine_cents: *fine_cents,
                    pulse_width: *pulse_width,
                },
                PatchNode::Noise { level, .. } => RuntimeNode::Noise {
                    noise: Noise::new(seed ^ (index as u64) << 8),
                    level: *level,
                },
                PatchNode::Zzfx { params, .. } => RuntimeNode::Zzfx {
                    synth: ZzfxSynth::new(params, sample_rate),
                    rng: seed ^ (index as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15),
                },
                PatchNode::Sample {
                    level,
                    tune_cents,
                    start_s,
                    keytrack,
                    ..
                } => RuntimeNode::Sample(SampleSource::new(
                    samples
                        .get(index)
                        .and_then(Option::clone)
                        .expect("the factory resolves every sample node"),
                    *level,
                    *tune_cents,
                    *start_s,
                    *keytrack,
                )),
                PatchNode::Filter {
                    mode,
                    cutoff_hz,
                    resonance,
                    ..
                } => RuntimeNode::Filter {
                    filter: Svf::new(*cutoff_hz, *resonance),
                    mode: *mode,
                    base_cutoff: *cutoff_hz,
                    base_resonance: *resonance,
                },
                PatchNode::Gain { level, .. } => RuntimeNode::Gain { level: *level },
                PatchNode::Delay {
                    frames,
                    mix,
                    feedback,
                    ..
                } => RuntimeNode::Delay {
                    buffer: vec![0.0; *frames as usize],
                    index: 0,
                    mix: *mix,
                    feedback: *feedback,
                },
                PatchNode::Mix { source, level, .. } => {
                    let source_index = params.nodes[..index]
                        .iter()
                        .position(|earlier| earlier.id() == source)
                        .expect("validated mix source");

                    RuntimeNode::Mix {
                        source_index,
                        level: *level,
                    }
                }
                PatchNode::Distortion {
                    drive, tone, mix, ..
                } => RuntimeNode::Distortion {
                    distortion: Distortion::new(*tone, *mix, sample_rate),
                    base_drive: *drive,
                },
                PatchNode::Chorus {
                    rate_hz,
                    depth,
                    mix,
                    ..
                } => RuntimeNode::Chorus {
                    chorus: Chorus::new(*rate_hz, *mix, sample_rate),
                    base_depth: *depth,
                },
                PatchNode::Reverb {
                    room, damp, mix, ..
                } => RuntimeNode::Reverb {
                    reverb: Reverb::new(*room, *damp, sample_rate),
                    base_mix: *mix,
                },
                PatchNode::Env {
                    attack_s,
                    decay_s,
                    sustain,
                    release_s,
                    target,
                    amount,
                    ..
                } => {
                    let mut env = Adsr::new(sample_rate);

                    env.set_times(*attack_s, *decay_s, *sustain, *release_s);

                    if *target == ModTarget::Amp {
                        amp_index = Some(index);
                    }

                    RuntimeNode::Env {
                        env,
                        target: *target,
                        amount: *amount,
                        value: 0.0,
                    }
                }
                PatchNode::Lfo {
                    shape,
                    rate_hz,
                    target,
                    amount,
                    ..
                } => RuntimeNode::Lfo {
                    lfo: Lfo::new(*shape, *rate_hz),
                    target: *target,
                    amount: *amount,
                    value: 0.0,
                },
            };

            nodes.push(runtime);
        }

        if amp_index.is_none() {
            let mut env = Adsr::new(sample_rate);

            env.set_times(0.005, 0.2, 0.7, 0.3);
            amp_index = Some(nodes.len());
            nodes.push(RuntimeNode::Env {
                env,
                target: ModTarget::Amp,
                amount: 1.0,
                value: 0.0,
            });
        }

        let first_distortion = params
            .nodes
            .iter()
            .position(|node| matches!(node, PatchNode::Distortion { .. }));
        let first_chorus = params
            .nodes
            .iter()
            .position(|node| matches!(node, PatchNode::Chorus { .. }));
        let first_reverb = params
            .nodes
            .iter()
            .position(|node| matches!(node, PatchNode::Reverb { .. }));

        Self {
            nodes,
            node_outputs,
            amp_index,
            first_distortion,
            first_chorus,
            first_reverb,
            note: 60,
            note_id: 0,
            age: 0,
            velocity: 1.0,
            bend: 0.0,
            pitch: PitchGlide::new(60.0),
            active: false,
            pending_release: false,
            sample_rate,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn trigger(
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

        if !retrigger {
            return;
        }

        for node in &mut self.nodes {
            match node {
                RuntimeNode::Env { env, .. } => {
                    env.kill();
                    env.note_on(1.0);
                }
                RuntimeNode::Lfo { lfo, .. } => lfo.reset(),
                RuntimeNode::Osc { osc, .. } => osc.reset(),
                RuntimeNode::Zzfx { synth, rng } => synth.trigger(splitmix_unit(rng)),
                RuntimeNode::Sample(source) => source.trigger(note),
                _ => {}
            }
        }
    }

    pub(crate) fn note_off(&mut self) {
        if self.is_active() {
            self.pending_release = true;
        }
    }

    pub(crate) fn release_sustained(&mut self) {
        if self.pending_release {
            self.pending_release = false;

            for node in &mut self.nodes {
                if let RuntimeNode::Env { env, .. } = node {
                    env.note_off();
                }
            }
        }
    }

    pub(crate) fn set_bend(&mut self, semitones: f32) {
        self.bend = semitones;
    }

    pub(crate) fn kill(&mut self) {
        for node in &mut self.nodes {
            if let RuntimeNode::Env { env, .. } = node {
                env.kill();
            }
        }

        self.active = false;
        self.pending_release = false;
    }

    pub(crate) fn silence(&mut self) {
        self.kill();

        for node in &mut self.nodes {
            match node {
                RuntimeNode::Filter { filter, .. } => filter.reset(),
                RuntimeNode::Delay { buffer, index, .. } => {
                    buffer.fill(0.0);
                    *index = 0;
                }
                RuntimeNode::Distortion { distortion, .. } => distortion.reset(),
                RuntimeNode::Chorus { chorus, .. } => chorus.reset(),
                RuntimeNode::Reverb { reverb, .. } => reverb.reset(),
                RuntimeNode::Zzfx { synth, .. } => synth.silence(),
                RuntimeNode::Sample(source) => source.silence(),
                _ => {}
            }
        }
    }

    pub(crate) fn is_active(&self) -> bool {
        if let Some(RuntimeNode::Env { env, .. }) =
            self.amp_index.and_then(|index| self.nodes.get(index))
        {
            if env.is_active() {
                return true;
            }
        } else if self.active {
            return true;
        }

        self.nodes.iter().any(|node| match node {
            RuntimeNode::Zzfx { synth, .. } => synth.is_active(),
            RuntimeNode::Sample(source) => source.is_playing(),
            _ => false,
        })
    }

    pub(crate) fn age(&self) -> u64 {
        self.age
    }

    pub(crate) fn is_held(&self) -> bool {
        if self.pending_release || !self.is_active() {
            return false;
        }

        match self.amp_index.and_then(|index| self.nodes.get(index)) {
            Some(RuntimeNode::Env { env, .. }) => env.stage() != Stage::Release,
            _ => self.active,
        }
    }

    pub(crate) fn note_id(&self) -> u64 {
        self.note_id
    }

    pub(crate) fn note(&self) -> u8 {
        self.note
    }

    #[inline(always)]
    pub(crate) fn next(&mut self) -> (f32, f32) {
        if !self.is_active() {
            return (0.0, 0.0);
        }

        let pitch = self.pitch.tick() + self.bend;

        let mut pitch_mod = 0.0f32;
        let mut cutoff_octaves = 0.0f32;
        let mut resonance_add = 0.0f32;
        let mut gain_mul = 1.0f32;
        let mut delay_mix_add = 0.0f32;
        let mut distortion_drive_add = 0.0f32;
        let mut chorus_depth_add = 0.0f32;
        let mut reverb_mix_add = 0.0f32;
        let mut amp_env = 1.0f32;
        let sample_rate = self.sample_rate;

        for node in &mut self.nodes {
            match node {
                RuntimeNode::Env {
                    env,
                    target,
                    amount,
                    value,
                } => {
                    *value = env.tick();

                    match target {
                        ModTarget::Amp => amp_env = *value * *amount,
                        ModTarget::Pitch => pitch_mod += *value * *amount,
                        ModTarget::FilterCutoff => cutoff_octaves += *value * *amount,
                        ModTarget::FilterResonance => resonance_add += *value * *amount,
                        ModTarget::GainLevel => gain_mul *= 1.0 - *amount + *amount * *value,
                        ModTarget::DelayMix => delay_mix_add += *value * *amount,
                        ModTarget::DistortionDrive => distortion_drive_add += *value * *amount,
                        ModTarget::ChorusDepth => chorus_depth_add += *value * *amount,
                        ModTarget::ReverbMix => reverb_mix_add += *value * *amount,
                    }
                }
                RuntimeNode::Lfo {
                    lfo,
                    target,
                    amount,
                    value,
                } => {
                    *value = lfo.next(sample_rate);

                    match target {
                        ModTarget::Amp => amp_env *= 1.0 + *value,
                        ModTarget::Pitch => pitch_mod += *value * *amount,
                        ModTarget::FilterCutoff => cutoff_octaves += *value * *amount,
                        ModTarget::FilterResonance => resonance_add += *value * *amount,
                        ModTarget::GainLevel => gain_mul *= 1.0 + *value * *amount,
                        ModTarget::DelayMix => delay_mix_add += *value * *amount,
                        ModTarget::DistortionDrive => distortion_drive_add += *value * *amount,
                        ModTarget::ChorusDepth => chorus_depth_add += *value * *amount,
                        ModTarget::ReverbMix => reverb_mix_add += *value * *amount,
                    }
                }
                _ => {}
            }
        }

        let frequency = note_frequency(pitch, pitch_mod);
        let mut signal = 0.0f32;
        let first_distortion = self.first_distortion;
        let first_chorus = self.first_chorus;
        let first_reverb = self.first_reverb;
        let node_outputs = &mut self.node_outputs;

        for (index, node) in self.nodes.iter_mut().enumerate() {
            match node {
                RuntimeNode::Osc {
                    osc,
                    level,
                    octave,
                    semitone,
                    fine_cents,
                    pulse_width,
                } => {
                    let semitones = *octave as f32 * 12.0 + *semitone as f32 + *fine_cents / 100.0;

                    osc.set_frequency(frequency * libm::exp2f(semitones / 12.0));
                    osc.set_pulse_width(*pulse_width);

                    let value = osc.next() * *level;

                    node_outputs[index] = value;
                    signal += value;
                }
                RuntimeNode::Noise { noise, level } => {
                    let value = noise.next_f32() * *level;

                    node_outputs[index] = value;
                    signal += value;
                }
                RuntimeNode::Zzfx { synth, .. } => {
                    let value = synth.next();

                    node_outputs[index] = value;
                    signal += value;
                }
                RuntimeNode::Sample(source) => {
                    let value = source.next(pitch_mod);

                    node_outputs[index] = value;
                    signal += value;
                }
                RuntimeNode::Mix {
                    source_index,
                    level,
                } => {
                    signal += node_outputs[*source_index] * *level;
                    node_outputs[index] = signal;
                }
                RuntimeNode::Gain { level } => {
                    signal *= *level;
                    node_outputs[index] = signal;
                }
                RuntimeNode::Filter {
                    filter,
                    mode,
                    base_cutoff,
                    base_resonance,
                } => {
                    let cutoff = *base_cutoff * libm::exp2f(cutoff_octaves);
                    let resonance = (*base_resonance + resonance_add).clamp(0.5, 8.0);

                    filter.set_cutoff(cutoff.clamp(20.0, 20_000.0));
                    filter.set_resonance(resonance);

                    let (low, band, high) = filter.next_outputs(sample_rate, signal);

                    signal = match mode {
                        FilterMode::Lowpass => low,
                        FilterMode::Highpass => high,
                        FilterMode::Bandpass => band,
                    };
                    node_outputs[index] = signal;
                }
                RuntimeNode::Delay {
                    buffer,
                    index: delay_index,
                    mix,
                    feedback,
                } => {
                    let delayed = buffer[*delay_index];
                    let mix_value = (*mix + delay_mix_add).clamp(0.0, 1.0);

                    buffer[*delay_index] = flush_denormal(signal + delayed * *feedback);
                    *delay_index += 1;

                    if *delay_index >= buffer.len() {
                        *delay_index = 0;
                    }

                    signal = signal * (1.0 - mix_value) + delayed * mix_value;
                    node_outputs[index] = signal;
                }
                RuntimeNode::Distortion {
                    distortion,
                    base_drive,
                } => {
                    let drive = if Some(index) == first_distortion {
                        (*base_drive + distortion_drive_add).clamp(0.0, 1.0)
                    } else {
                        *base_drive
                    };

                    signal = distortion.next(signal, drive);
                    node_outputs[index] = signal;
                }
                RuntimeNode::Chorus { chorus, base_depth } => {
                    let depth = if Some(index) == first_chorus {
                        (*base_depth + chorus_depth_add).clamp(0.0, 1.0)
                    } else {
                        *base_depth
                    };

                    signal = chorus.next(signal, depth);
                    node_outputs[index] = signal;
                }
                RuntimeNode::Reverb { reverb, base_mix } => {
                    let mix = if Some(index) == first_reverb {
                        (*base_mix + reverb_mix_add).clamp(0.0, 1.0)
                    } else {
                        *base_mix
                    };

                    signal = reverb.next(signal, mix);
                    node_outputs[index] = signal;
                }
                RuntimeNode::Env { value, .. } => node_outputs[index] = *value,
                RuntimeNode::Lfo { value, .. } => node_outputs[index] = *value,
            }
        }

        let velocity_scale = 0.4 + 0.6 * self.velocity;
        let value = flush_denormal(
            (signal * amp_env * gain_mul * velocity_scale).clamp(-VOICE_CEILING, VOICE_CEILING),
        );

        (value, value)
    }
}
