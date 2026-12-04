pub const DEFAULT_GLIDE_S: f32 = 0.06;

pub fn glide_seconds(declared: f32) -> f32 {
    if declared > 0.0 {
        declared
    } else {
        DEFAULT_GLIDE_S
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PitchGlide {
    value: f32,
    target: f32,
    step: f32,
    remaining: u32,
}

impl PitchGlide {
    pub fn new(note: f32) -> Self {
        Self {
            value: note,
            target: note,
            step: 0.0,
            remaining: 0,
        }
    }

    pub fn jump(&mut self, note: f32) {
        *self = Self::new(note);
    }

    pub fn slide(&mut self, note: f32, seconds: f32, tick_rate: f32) {
        let ticks = (seconds * tick_rate).round().max(1.0) as u32;

        self.target = note;
        self.step = (note - self.value) / ticks as f32;
        self.remaining = ticks;
    }

    #[inline(always)]
    pub fn tick(&mut self) -> f32 {
        if self.remaining > 0 {
            self.remaining -= 1;
            self.value = if self.remaining == 0 {
                self.target
            } else {
                self.value + self.step
            };
        }

        self.value
    }

    pub fn value(&self) -> f32 {
        self.value
    }

    pub fn is_sliding(&self) -> bool {
        self.remaining > 0
    }

    pub fn target(&self) -> f32 {
        self.target
    }

    pub fn go(&mut self, note: f32, glide: Option<f32>, tick_rate: f32) {
        match glide {
            Some(seconds) => self.slide(note, seconds, tick_rate),
            None => self.jump(note),
        }
    }
}
