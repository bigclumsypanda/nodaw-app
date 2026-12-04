use crate::dsp::{gain_from_db, DelayLine, Smoothed};
use crate::engine::declick::WrapDeclick;
use crate::traits::{Effect, Instrument};

pub const PARAM_RAMP_FRAMES: u32 = 240;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SidechainTarget {
    Track(u16),
    Bus(u16),
}

pub const INSERT_CROSSFADE_FRAMES: u32 = 480;

pub struct EngineInsert {
    pub effect: Box<dyn Effect>,
    pub sidechain: Option<SidechainTarget>,
    previous: Option<Box<dyn Effect>>,
    fade_remaining: u32,
    fade: Vec<f32>,
}

impl EngineInsert {
    pub fn new(effect: Box<dyn Effect>, sidechain: Option<SidechainTarget>, block: usize) -> Self {
        Self {
            effect,
            sidechain,
            previous: None,
            fade_remaining: 0,
            fade: vec![0.0; block * 2],
        }
    }

    pub fn render(
        &mut self,
        input: &[f32],
        output: &mut [f32],
        frames: usize,
        sample_rate: f32,
        feed: Option<&[f32]>,
    ) {
        self.effect
            .render_with_sidechain(input, output, frames, sample_rate, feed);

        if self.fade_remaining == 0 {
            return;
        }

        let Some(previous) = self.previous.as_mut() else {
            self.fade_remaining = 0;

            return;
        };

        previous.render_with_sidechain(input, &mut self.fade, frames, sample_rate, feed);

        for index in 0..frames {
            let left = self.fade_remaining.saturating_sub(index as u32);
            let old = left as f32 / INSERT_CROSSFADE_FRAMES as f32;
            let new = 1.0 - old;

            output[index * 2] = output[index * 2] * new + self.fade[index * 2] * old;
            output[index * 2 + 1] = output[index * 2 + 1] * new + self.fade[index * 2 + 1] * old;
        }

        self.fade_remaining = self.fade_remaining.saturating_sub(frames as u32);
    }

    pub fn replace(&mut self, mut next: Box<dyn Effect>) -> Option<Box<dyn Effect>> {
        if self.effect.adopt(next.as_mut()) {
            return Some(next);
        }

        let current = std::mem::replace(&mut self.effect, next);

        if self.fade_remaining > 0 && self.previous.is_some() {
            self.fade_remaining = INSERT_CROSSFADE_FRAMES;

            return Some(current);
        }

        self.fade_remaining = INSERT_CROSSFADE_FRAMES;

        self.previous.replace(current)
    }

    pub fn automate(&mut self, param: crate::plan::AutomationParam, value: f32) {
        self.effect.automate(param, value);

        if let Some(previous) = self.previous.as_mut() {
            previous.automate(param, value);
        }
    }

    pub fn automates_by_events(&self) -> bool {
        self.effect.automates_by_events()
    }

    pub fn automate_at(&mut self, param: crate::plan::AutomationParam, value: f32, frame: usize) {
        self.effect.automate_at(param, value, frame);
    }

    pub fn automation_reset(&mut self) {
        self.effect.automation_reset();

        if let Some(previous) = self.previous.as_mut() {
            previous.automation_reset();
        }
    }

    pub fn has_previous(&self) -> bool {
        self.previous.is_some()
    }

    pub fn take_faded(&mut self) -> Option<Box<dyn Effect>> {
        if self.fade_remaining > 0 {
            return None;
        }

        self.previous.take()
    }

    fn seek(&mut self, frame: u64) {
        self.effect.seek(frame);
        self.fade_remaining = 0;
    }

    pub fn take_state_from(&mut self, playing: &mut EngineInsert) {
        self.effect.take_state(playing.effect.as_mut());
    }

    fn enter(&mut self, frame: u64) {
        self.effect.enter(frame);
    }

    fn wrap(&mut self, frame: u64) {
        self.effect.wrap(frame);
    }

    pub fn reset(&mut self) {
        self.effect.reset();
        self.fade_remaining = 0;
    }
}

pub struct EngineTrack {
    pub id: String,
    pub instrument: Box<dyn Instrument>,
    pub inserts: Vec<EngineInsert>,
    pub latency_frames: u32,
    pub compensation_left: DelayLine,
    pub compensation_right: DelayLine,
    pub base_gain_db: f32,
    pub fader: Smoothed,
    pub mute_gain: Smoothed,
    pub pan: Smoothed,
    pub mute: bool,
    pub solo: bool,
    pub bus: usize,
    pub sends: Vec<(usize, Smoothed)>,
    pub send_gains: Vec<f32>,
    pub feed_delays: Vec<(DelayLine, DelayLine)>,
    pub param_curves: Vec<Vec<f32>>,
    pub declick: WrapDeclick,
}

impl EngineTrack {
    pub fn set_fader_db(&mut self, gain_db: f32) {
        self.base_gain_db = gain_db;
        self.fader
            .set_target(gain_from_db(gain_db), PARAM_RAMP_FRAMES);
    }

    pub fn refresh_mute_gain(&mut self, any_solo: bool) {
        let target = if self.mute || (any_solo && !self.solo) {
            0.0
        } else {
            1.0
        };
        self.mute_gain.set_target(target, PARAM_RAMP_FRAMES);
    }

    pub fn reset(&mut self, frame: u64) {
        self.instrument.seek(frame);
        self.declick.clear();

        for insert in &mut self.inserts {
            insert.seek(frame);
        }

        self.compensation_left.reset();
        self.compensation_right.reset();

        for (left, right) in &mut self.feed_delays {
            left.reset();
            right.reset();
        }

        self.fader.snap(self.fader.target());
        self.mute_gain.snap(self.mute_gain.target());
        self.pan.snap(self.pan.target());

        for (_, send) in &mut self.sends {
            send.snap(send.target());
        }
    }

    pub fn enter(&mut self, frame: u64) {
        self.instrument.seek(frame);

        for insert in &mut self.inserts {
            insert.enter(frame);
        }

        self.fader.snap(self.fader.target());
        self.mute_gain.snap(self.mute_gain.target());
        self.pan.snap(self.pan.target());

        for (_, send) in &mut self.sends {
            send.snap(send.target());
        }
    }

    pub fn wrap(&mut self, frame: u64) {
        self.instrument.seek(frame);
        self.declick.wrapped();

        for insert in &mut self.inserts {
            insert.wrap(frame);
        }
    }
}

pub struct TrackLane {
    pub(crate) instrument: Vec<f32>,
    pub(crate) a: Vec<f32>,
    pub(crate) b: Vec<f32>,
    pub(crate) post: Vec<f32>,
    pub(crate) nonfinite: Vec<u64>,
    pub(crate) independent: bool,
}

impl TrackLane {
    pub(crate) fn new(block: usize, independent: bool) -> Self {
        Self {
            instrument: vec![0.0; block * 2],
            a: vec![0.0; block * 2],
            b: vec![0.0; block * 2],
            post: vec![0.0; block * 2],
            nonfinite: Vec::with_capacity(block),
            independent,
        }
    }

    pub(crate) fn report_nonfinite(&mut self, frame: u64) {
        if self.nonfinite.len() < self.nonfinite.capacity() {
            self.nonfinite.push(frame);
        }
    }
}

pub struct EngineBus {
    pub id: String,
    pub gain: Smoothed,
    pub pan: f32,
    pub mute: bool,
    pub output: Option<usize>,
    pub inserts: Vec<EngineInsert>,
    pub downstream_latency: u32,
}

impl EngineBus {
    pub fn reset(&mut self, frame: u64) {
        for insert in &mut self.inserts {
            insert.seek(frame);
        }

        self.gain.snap(self.gain.target());
    }

    pub fn enter(&mut self, frame: u64) {
        for insert in &mut self.inserts {
            insert.enter(frame);
        }

        self.gain.snap(self.gain.target());
    }

    pub fn wrap(&mut self, frame: u64) {
        for insert in &mut self.inserts {
            insert.wrap(frame);
        }
    }
}

pub struct EngineMaster {
    pub gain: Smoothed,
    pub inserts: Vec<EngineInsert>,
}

impl EngineMaster {
    pub fn reset(&mut self, frame: u64) {
        for insert in &mut self.inserts {
            insert.seek(frame);
        }

        self.gain.snap(self.gain.target());
    }

    pub fn enter(&mut self, frame: u64) {
        for insert in &mut self.inserts {
            insert.enter(frame);
        }

        self.gain.snap(self.gain.target());
    }

    pub fn wrap(&mut self, frame: u64) {
        for insert in &mut self.inserts {
            insert.wrap(frame);
        }
    }
}

#[inline(always)]
pub fn pan_gains(pan: f32) -> (f32, f32) {
    let angle = (pan.clamp(-1.0, 1.0) + 1.0) * core::f32::consts::FRAC_PI_4;

    (libm::cosf(angle), libm::sinf(angle))
}
