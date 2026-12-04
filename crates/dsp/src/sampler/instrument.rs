use std::path::Path;
use std::sync::Arc;

use crate::dsp::{flush_denormal, gain_from_db, Adsr, PerformanceControls};
use crate::synth::voice::note_frequency;
use crate::traits::{Instrument, ParamId, SplitEvent, SplitEventKind};

use super::cache::SampleCache;
use super::library::{registered_sample_path, PackFileLibrary};
use super::sfz::{parse_sfz, resolve_sample, LoopMode, SfzRegion, Trigger, MAX_SFZ_BYTES};
use super::wav::SampleData;

const MAX_SAMPLER_VOICES: usize = 32;
const VOICE_CEILING: f32 = 4.0;

struct RegionRuntime {
    region: SfzRegion,
    data: Arc<SampleData>,
    base_frequency: f32,
    gain: f32,
    left: f32,
    right: f32,
    loop_end: f64,
}

struct SamplerVoice {
    region: usize,
    position: f64,
    increment: f64,
    amp_env: Adsr,
    active: bool,
    note: u8,
    note_id: u64,
    velocity: f32,
    gain: f32,
    age: u64,
    pending_release: bool,
}

impl SamplerVoice {
    fn new(sample_rate: f32) -> Self {
        Self {
            region: 0,
            position: 0.0,
            increment: 1.0,
            amp_env: Adsr::new(sample_rate),
            active: false,
            note: 0,
            note_id: 0,
            velocity: 1.0,
            gain: 1.0,
            age: 0,
            pending_release: false,
        }
    }

    fn kill(&mut self) {
        self.amp_env.kill();
        self.active = false;
        self.pending_release = false;
    }
}

const MAX_HELD_NOTES: usize = 32;

pub struct SamplerInstrument {
    regions: Vec<RegionRuntime>,
    voices: Vec<SamplerVoice>,
    held: Vec<(u8, u64, f32)>,
    gain: f32,
    bend: f32,
    sustain: bool,
    performance: PerformanceControls,
    rr_counter: u32,
    last_keyswitch: Option<u8>,
    age: u64,
    sample_rate: f32,
}

impl SamplerInstrument {
    pub fn load(
        sfz_path: &Path,
        content_root: &Path,
        gain_db: f32,
        sample_rate: f32,
    ) -> Result<Self, String> {
        let root = dunce::canonicalize(content_root)
            .map_err(|error| format!("cannot open content root: {error}"))?;
        let sfz_path = dunce::canonicalize(sfz_path)
            .map_err(|error| format!("cannot open sfz `{}`: {error}", sfz_path.display()))?;

        if !sfz_path.starts_with(&root) {
            return Err("sfz path escapes the content root".into());
        }

        let metadata = std::fs::metadata(&sfz_path)
            .map_err(|error| format!("cannot open sfz `{}`: {error}", sfz_path.display()))?;

        if metadata.len() as usize > MAX_SFZ_BYTES {
            return Err(format!(
                "sfz `{}` is larger than {MAX_SFZ_BYTES} bytes",
                sfz_path.display()
            ));
        }

        let text = std::fs::read_to_string(&sfz_path)
            .map_err(|error| format!("cannot read sfz `{}`: {error}", sfz_path.display()))?;

        Self::from_text(&text, gain_db, sample_rate, |region| {
            let path = resolve_sample(&sfz_path, &region.sample)?;
            let canonical = dunce::canonicalize(&path)
                .map_err(|error| format!("cannot open sample `{}`: {error}", path.display()))?;

            if !canonical.starts_with(&root) {
                return Err(format!(
                    "sample `{}` escapes the content root",
                    region.sample
                ));
            }

            SampleCache::load(&canonical, 48_000)
        })
    }

    pub fn load_registered(sfz_path: &str, gain_db: f32, sample_rate: f32) -> Result<Self, String> {
        let text = PackFileLibrary::sfz(sfz_path)
            .ok_or_else(|| format!("sfz `{sfz_path}` is not registered"))?;

        Self::from_text(&text, gain_db, sample_rate, |region| {
            let path = registered_sample_path(sfz_path, &region.sample)?;

            PackFileLibrary::sample(&path)
                .ok_or_else(|| format!("sample `{path}` is not registered"))
        })
    }

    fn from_text(
        text: &str,
        gain_db: f32,
        sample_rate: f32,
        mut sample_for: impl FnMut(&SfzRegion) -> Result<Arc<SampleData>, String>,
    ) -> Result<Self, String> {
        let regions = parse_sfz(text).map_err(|error| error.to_string())?;
        let mut runtimes = Vec::with_capacity(regions.len());

        for region in regions {
            let data = sample_for(&region)?;

            let base_frequency = note_frequency(
                region.pitch_keycenter as f32 + region.transpose as f32 + region.tune / 100.0,
                0.0,
            );
            let angle = (region.pan.clamp(-1.0, 1.0) + 1.0) * core::f32::consts::FRAC_PI_4;
            let loop_end = (region.loop_end as usize).min(data.frames) as f64;
            let gain = gain_from_db(region.volume_db);

            runtimes.push(RegionRuntime {
                loop_end,
                region,
                data,
                base_frequency,
                gain,
                left: libm::cosf(angle),
                right: libm::sinf(angle),
            });
        }

        let mut voices = Vec::with_capacity(MAX_SAMPLER_VOICES);

        for _ in 0..MAX_SAMPLER_VOICES {
            voices.push(SamplerVoice::new(sample_rate));
        }

        Ok(Self {
            regions: runtimes,
            voices,
            held: Vec::with_capacity(MAX_HELD_NOTES),
            gain: gain_from_db(gain_db),
            bend: 0.0,
            sustain: false,
            performance: PerformanceControls::new(),
            rr_counter: 0,
            last_keyswitch: None,
            age: 1,
            sample_rate,
        })
    }

    pub fn region_count(&self) -> usize {
        self.regions.len()
    }

    fn apply(&mut self, kind: SplitEventKind) {
        match kind {
            SplitEventKind::NoteOn {
                id,
                pitch,
                velocity,
                ..
            } => self.note_on(pitch, id, velocity),
            SplitEventKind::NoteOff { id, pitch } => self.note_off(id, pitch),
            SplitEventKind::Control { controller, value } => self.set_controller(controller, value),
            SplitEventKind::PitchBend { semitones } => self.set_bend(semitones),
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn sw_active(&self, region: &SfzRegion) -> bool {
        match region.sw_last {
            Some(last) => self.last_keyswitch == Some(last),
            None => true,
        }
    }

    fn is_keyswitch_note(&self, note: u8) -> bool {
        for runtime in &self.regions {
            let region = &runtime.region;

            if region.sw_last.is_some() && region.sw_lokey <= note && note <= region.sw_hikey {
                return true;
            }
        }

        false
    }

    fn note_on(&mut self, note: u8, id: u64, velocity: u8) {
        if self.is_keyswitch_note(note) {
            self.last_keyswitch = Some(note);
        }

        if self.held.len() >= MAX_HELD_NOTES {
            self.held.remove(0);
        }

        self.held.push((note, id, velocity as f32 / 127.0));

        let selected = self.select_attack_region(note, velocity);

        if selected.is_none() {
            return;
        }

        let selected = selected.expect("checked");
        let group = self.regions[selected].region.group;

        if group != 0 {
            let regions = &self.regions;

            for voice in &mut self.voices {
                if voice.active && regions[voice.region].region.off_by == group {
                    voice.kill();
                }
            }
        }

        self.start_voice(selected, note, id, velocity as f32 / 127.0);
    }

    fn select_attack_region(&mut self, note: u8, velocity: u8) -> Option<usize> {
        let mut length = 1u32;
        let mut first: Option<usize> = None;

        for (index, runtime) in self.regions.iter().enumerate() {
            let region = &runtime.region;

            if region.trigger != Trigger::Attack
                || !region.matches(note, velocity)
                || !self.sw_active(region)
            {
                continue;
            }

            if first.is_none() {
                first = Some(index);
            }

            length = length.max(region.seq_length);
        }

        let first = first?;

        if length <= 1 {
            self.rr_counter = self.rr_counter.wrapping_add(1);

            return Some(first);
        }

        let position = (self.rr_counter % length) + 1;
        self.rr_counter = self.rr_counter.wrapping_add(1);

        for (index, runtime) in self.regions.iter().enumerate() {
            let region = &runtime.region;

            if region.trigger == Trigger::Attack
                && region.matches(note, velocity)
                && self.sw_active(region)
                && region.seq_position == position
            {
                return Some(index);
            }
        }

        Some(first)
    }

    fn start_voice(&mut self, region_index: usize, note: u8, id: u64, velocity: f32) {
        let age = self.age;
        self.age = self.age.wrapping_add(1);

        let voice_index = self
            .voices
            .iter()
            .position(|voice| !voice.active)
            .unwrap_or_else(|| {
                let mut oldest = 0usize;
                let mut oldest_age = u64::MAX;

                for (index, voice) in self.voices.iter().enumerate() {
                    if voice.age < oldest_age {
                        oldest_age = voice.age;
                        oldest = index;
                    }
                }

                oldest
            });

        let runtime = &self.regions[region_index];
        let region = &runtime.region;
        let bend = self.bend;
        let frequency = note_frequency(played_note(region, note), bend);
        let increment = frequency as f64 / runtime.base_frequency as f64;
        let start = (region.offset as usize).min(runtime.data.frames.saturating_sub(1)) as f64;
        let gain = 1.0 - region.amp_veltrack + region.amp_veltrack * velocity;
        let envelope = region.ampeg;

        let voice = &mut self.voices[voice_index];

        voice.region = region_index;
        voice.position = start;
        voice.increment = increment;
        voice.note = note;
        voice.note_id = id;
        voice.velocity = velocity;
        voice.gain = gain;
        voice.age = age;
        voice.pending_release = false;
        voice.amp_env.set_times(
            envelope.attack_s,
            envelope.decay_s,
            envelope.sustain,
            envelope.release_s,
        );
        voice.amp_env.kill();
        voice.amp_env.note_on(1.0);
        voice.active = true;
    }

    fn note_off(&mut self, id: u64, note: u8) {
        let held = self
            .held
            .iter()
            .rposition(|&(held_note, held_id, _)| held_id == id || (id == 0 && held_note == note));
        let released_velocity = held.map(|position| self.held.remove(position).2);
        let sustain = self.sustain;

        for voice in &mut self.voices {
            let matches = voice.active
                && ((id != 0 && voice.note_id == id) || (id == 0 && voice.note == note));

            if matches && !voice.pending_release {
                voice.pending_release = true;

                if !sustain {
                    voice.pending_release = false;
                    voice.amp_env.note_off();
                }
            }
        }

        let Some(velocity) = released_velocity else {
            return;
        };

        let velocity_byte = ((velocity * 127.0).round() as u8).max(1);

        for index in 0..self.regions.len() {
            let runtime = &self.regions[index];
            let region = &runtime.region;

            if region.trigger != Trigger::Release
                || !region.matches(note, velocity_byte)
                || !self.sw_active(region)
            {
                continue;
            }

            self.start_voice(index, note, id, velocity);
        }
    }

    fn set_controller(&mut self, controller: u8, value: u8) {
        if self.performance.control(controller, value) {
            return;
        }

        if controller == 64 {
            self.sustain = value >= 64;

            if !self.sustain {
                for voice in &mut self.voices {
                    if voice.pending_release {
                        voice.pending_release = false;
                        voice.amp_env.note_off();
                    }
                }
            }
        }
    }

    fn set_bend(&mut self, semitones: f32) {
        self.bend = semitones;

        for voice in &mut self.voices {
            if voice.active {
                let runtime = &self.regions[voice.region];

                voice.increment =
                    note_frequency(played_note(&runtime.region, voice.note), semitones) as f64
                        / runtime.base_frequency as f64;
            }
        }
    }
}

fn played_note(region: &SfzRegion, note: u8) -> f32 {
    let centre = f32::from(region.pitch_keycenter);

    centre + (f32::from(note) - centre) * region.pitch_keytrack / 100.0
}

impl Instrument for SamplerInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() && events[cursor].frame <= index {
                self.apply(events[cursor].kind);
                cursor += 1;
            }

            let (expression, vibrato) = self.performance.tick(self.sample_rate);
            let vibrato_ratio = if vibrato == 0.0 {
                1.0
            } else {
                libm::exp2(f64::from(vibrato) / 12.0)
            };
            let mut left = 0.0f32;
            let mut right = 0.0f32;

            for voice in &mut self.voices {
                if !voice.active {
                    continue;
                }

                let runtime = &self.regions[voice.region];
                let data = &runtime.data;
                let region = &runtime.region;

                if region.loop_mode == LoopMode::Continuous
                    && runtime.loop_end > region.loop_start as f64
                    && voice.position >= runtime.loop_end
                {
                    voice.position = region.loop_start as f64 + (voice.position - runtime.loop_end);
                }

                if voice.position >= data.frames as f64 {
                    voice.kill();

                    continue;
                }

                let sample_left = data.read(voice.position, 0);
                let sample_right = if data.channels > 1 {
                    data.read(voice.position, 1)
                } else {
                    sample_left
                };
                let envelope = voice.amp_env.tick();
                let gain = voice.gain * runtime.gain * self.gain * expression;

                left += sample_left * runtime.left * gain * envelope;
                right += sample_right * runtime.right * gain * envelope;
                voice.position += voice.increment * vibrato_ratio;

                if !voice.amp_env.is_active() {
                    voice.active = false;
                }
            }

            out[index * 2] = flush_denormal(left.clamp(-VOICE_CEILING, VOICE_CEILING));
            out[index * 2 + 1] = flush_denormal(right.clamp(-VOICE_CEILING, VOICE_CEILING));
        }
    }

    fn set_param_curve(&mut self, _param: ParamId, _curve: &[f32]) {}

    fn handle_event(&mut self, event: SplitEventKind) {
        self.apply(event);
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.kill();
        }

        self.bend = 0.0;
        self.sustain = false;
        self.performance.reset();
        self.held.clear();
        self.rr_counter = 0;
        self.last_keyswitch = None;
        self.age = 1;
        let _ = self.sample_rate;
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(|voice| voice.active)
    }
}
