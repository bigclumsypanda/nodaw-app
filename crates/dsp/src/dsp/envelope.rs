#[derive(Clone, Debug)]
pub struct Adsr {
    sample_rate: f32,
    stage: Stage,
    level: f32,
    attack: f32,
    decay: f32,
    sustain: f32,
    release: f32,
    release_step: f32,
    velocity: f32,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Stage {
    Idle,
    Attack,
    Decay,
    Sustain,
    Release,
}

impl Adsr {
    pub fn new(sample_rate: f32) -> Self {
        let mut envelope = Self {
            sample_rate,
            stage: Stage::Idle,
            level: 0.0,
            attack: 0.01,
            decay: 0.1,
            sustain: 0.7,
            release: 0.2,
            release_step: 0.0,
            velocity: 1.0,
        };
        envelope.set_times(0.01, 0.1, 0.7, 0.2);

        envelope
    }

    pub fn set_times(&mut self, attack: f32, decay: f32, sustain: f32, release: f32) {
        let release = release.max(0.0);
        let retimed = release != self.release;

        self.attack = attack.max(0.0);
        self.decay = decay.max(0.0);
        self.sustain = sustain.clamp(0.0, 1.0);
        self.release = release;

        if retimed && self.stage == Stage::Release {
            self.release_step = self.level / (self.release * self.sample_rate).max(1.0);
        }
    }

    pub fn note_on(&mut self, velocity: f32) {
        self.velocity = velocity.clamp(0.0, 1.0);
        self.stage = Stage::Attack;

        if self.attack <= 0.0 {
            self.level = 1.0;
            self.stage = Stage::Decay;
        }
    }

    pub fn note_off(&mut self) {
        if self.stage == Stage::Idle {
            return;
        }

        if self.level <= 0.0 {
            self.stage = Stage::Idle;

            return;
        }

        self.release_step = self.level / (self.release * self.sample_rate).max(1.0);
        self.stage = Stage::Release;
    }

    pub fn kill(&mut self) {
        self.stage = Stage::Idle;
        self.level = 0.0;
    }

    pub fn is_active(&self) -> bool {
        self.stage != Stage::Idle
    }

    pub fn stage(&self) -> Stage {
        self.stage
    }

    #[inline(always)]
    pub fn tick(&mut self) -> f32 {
        match self.stage {
            Stage::Idle => {
                return 0.0;
            }
            Stage::Attack => {
                self.level += 1.0 / (self.attack * self.sample_rate).max(1.0);

                if self.level >= 1.0 {
                    self.level = 1.0;
                    self.stage = Stage::Decay;
                }
            }
            Stage::Decay => {
                self.level -= (1.0 - self.sustain) / (self.decay * self.sample_rate).max(1.0);

                if self.level <= self.sustain {
                    self.level = self.sustain;
                    self.stage = Stage::Sustain;
                }
            }
            Stage::Sustain => {}
            Stage::Release => {
                self.level -= self.release_step;

                if self.level <= 0.0 {
                    self.level = 0.0;
                    self.stage = Stage::Idle;
                }
            }
        }

        self.level * self.velocity
    }
}
