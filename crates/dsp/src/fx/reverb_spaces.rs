use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum ReverbSpace {
    RoomSmall,
    RoomWarm,
    Studio,
    PlateBright,
    PlateDark,
    Hall,
    HallLarge,
    Cathedral,
    AmbientWash,
    ShimmerlessPad,
    Galactic,
    Verbity,
    Kplate,
    Kcathedral,
    ChorusHall,
    Fdn,
}

impl ReverbSpace {
    pub const ALL: [ReverbSpace; 16] = [
        ReverbSpace::RoomSmall,
        ReverbSpace::RoomWarm,
        ReverbSpace::Studio,
        ReverbSpace::PlateBright,
        ReverbSpace::PlateDark,
        ReverbSpace::Hall,
        ReverbSpace::HallLarge,
        ReverbSpace::Cathedral,
        ReverbSpace::AmbientWash,
        ReverbSpace::ShimmerlessPad,
        ReverbSpace::Galactic,
        ReverbSpace::Verbity,
        ReverbSpace::Kplate,
        ReverbSpace::Kcathedral,
        ReverbSpace::ChorusHall,
        ReverbSpace::Fdn,
    ];

    pub fn name(self) -> &'static str {
        match self {
            ReverbSpace::RoomSmall => "room-small",
            ReverbSpace::RoomWarm => "room-warm",
            ReverbSpace::Studio => "studio",
            ReverbSpace::PlateBright => "plate-bright",
            ReverbSpace::PlateDark => "plate-dark",
            ReverbSpace::Hall => "hall",
            ReverbSpace::HallLarge => "hall-large",
            ReverbSpace::Cathedral => "cathedral",
            ReverbSpace::AmbientWash => "ambient-wash",
            ReverbSpace::ShimmerlessPad => "shimmerless-pad",
            ReverbSpace::Galactic => "galactic",
            ReverbSpace::Verbity => "verbity",
            ReverbSpace::Kplate => "kplate",
            ReverbSpace::Kcathedral => "kcathedral",
            ReverbSpace::ChorusHall => "chorus-hall",
            ReverbSpace::Fdn => "fdn",
        }
    }

    pub fn design(self) -> SpaceDesign {
        match self {
            ReverbSpace::RoomSmall => SpaceDesign::cloud(
                CloudSpace::new(0.116, 40.0, ROOM_SMALL),
                (0.3, 0.9),
                (0.15, 0.35),
                -7.0,
            ),
            ReverbSpace::RoomWarm => SpaceDesign::cloud(
                CloudSpace::new(0.259, 55.0, ROOM_WARM),
                (0.45, 1.2),
                (0.25, 0.6),
                -7.5,
            ),
            ReverbSpace::Studio => SpaceDesign::cloud(
                CloudSpace::new(0.365, 70.0, STUDIO),
                (0.6, 1.6),
                (0.35, 0.45),
                -8.2,
            ),
            ReverbSpace::PlateBright => SpaceDesign::cloud(
                CloudSpace::new(0.508, 90.0, PLATE_BRIGHT),
                (1.0, 2.6),
                (0.5, 0.2),
                -0.4,
            ),
            ReverbSpace::PlateDark => SpaceDesign::cloud(
                CloudSpace::new(0.596, 96.0, PLATE_DARK),
                (1.2, 3.2),
                (0.55, 0.6),
                1.2,
            ),
            ReverbSpace::Hall => SpaceDesign::cloud(
                CloudSpace::new(1.779, 220.0, HALL),
                (1.6, 3.6),
                (0.65, 0.45),
                -7.5,
            ),
            ReverbSpace::HallLarge => SpaceDesign::cloud(
                CloudSpace::new(3.370, 360.0, HALL),
                (2.4, 5.2),
                (0.8, 0.45),
                -7.6,
            ),
            ReverbSpace::Cathedral => SpaceDesign::cloud(
                CloudSpace::new(5.090, 600.0, CATHEDRAL),
                (4.0, 8.5),
                (0.95, 0.55),
                -4.1,
            ),
            ReverbSpace::AmbientWash => SpaceDesign::cloud(
                CloudSpace::new(6.758, 450.0, AMBIENT_WASH),
                (6.0, 13.0),
                (0.98, 0.6),
                4.0,
            ),
            ReverbSpace::ShimmerlessPad => SpaceDesign::cloud(
                CloudSpace::new(2.761, 300.0, SHIMMERLESS_PAD),
                (3.0, 7.5),
                (0.9, 0.55),
                3.7,
            ),
            ReverbSpace::Galactic => {
                SpaceDesign::airwindows(GALACTIC, (1.5, 9.0), (0.85, 0.4), -1.4)
            }
            ReverbSpace::Verbity => {
                SpaceDesign::airwindows(VERBITY, (0.8, 5.0), (0.7, 0.45), -16.4)
            }
            ReverbSpace::Kplate => SpaceDesign::airwindows(KPLATE, (0.8, 4.0), (0.55, 0.3), 4.1),
            ReverbSpace::Kcathedral => {
                SpaceDesign::airwindows(KCATHEDRAL, (2.0, 9.0), (0.9, 0.5), 5.1)
            }
            ReverbSpace::ChorusHall => SpaceDesign {
                engine: SpaceEngine::Jpverb(CHORUS_HALL),
                rt60: (2.4, 4.8),
                fdn: (0.75, 0.4),
                gain_db: -7.2,
            },
            ReverbSpace::Fdn => SpaceDesign {
                engine: SpaceEngine::Fdn,
                rt60: (0.6, 4.0),
                fdn: (0.7, 0.4),
                gain_db: 0.0,
            },
        }
    }
}

pub struct SpaceDesign {
    pub engine: SpaceEngine,
    pub rt60: (f32, f32),
    pub fdn: (f32, f32),
    pub gain_db: f32,
}

impl SpaceDesign {
    fn cloud(space: CloudSpace, rt60: (f32, f32), fdn: (f32, f32), gain_db: f32) -> Self {
        Self {
            engine: SpaceEngine::Cloud(space),
            rt60,
            fdn,
            gain_db,
        }
    }

    fn airwindows(space: AirwindowsSpace, rt60: (f32, f32), fdn: (f32, f32), gain_db: f32) -> Self {
        Self {
            engine: SpaceEngine::Airwindows(space),
            rt60,
            fdn,
            gain_db,
        }
    }
}

pub enum SpaceEngine {
    Cloud(CloudSpace),
    Airwindows(AirwindowsSpace),
    Jpverb(JpverbSpace),
    Fdn,
}

pub struct JpverbSpace {
    pub t60: (f32, f32),
    pub size: (f32, f32),
    pub damp: f32,
    pub early_diff: f32,
    pub mod_depth: f32,
    pub mod_freq: f32,
    pub bands: (f32, f32, f32),
    pub crossovers: (f32, f32),
}

const CHORUS_HALL: JpverbSpace = JpverbSpace {
    t60: (1.6, 4.5),
    size: (1.0, 1.8),
    damp: 0.35,
    early_diff: 0.707,
    mod_depth: 0.3,
    mod_freq: 1.2,
    bands: (1.0, 0.9, 0.6),
    crossovers: (450.0, 3_500.0),
};

pub struct AirwindowsSpace {
    pub algorithm: &'static str,
    pub values: &'static [(&'static str, f32)],
    pub room: &'static [(&'static str, f32, f32)],
}

impl AirwindowsSpace {
    pub fn values_at(&self, room: f32) -> Vec<(&'static str, f32)> {
        let mut values = self.values.to_vec();

        for (key, low, high) in self.room {
            values.push((key, low + (high - low) * room.clamp(0.0, 1.0)));
        }

        values
    }
}

const GALACTIC: AirwindowsSpace = AirwindowsSpace {
    algorithm: "Galactic3",
    values: &[
        ("brightns", 0.5),
        ("detune", 0.5),
        ("derez", 1.0),
        ("drywet", 1.0),
    ],
    room: &[("replace", 0.95, 0.6), ("bigness", 0.5, 0.85)],
};

const VERBITY: AirwindowsSpace = AirwindowsSpace {
    algorithm: "Verbity2",
    values: &[("mulch", 0.5), ("wetness", 1.0)],
    room: &[("rmsize", 0.3, 0.6), ("sustain", 0.25, 0.55)],
};

const KPLATE: AirwindowsSpace = AirwindowsSpace {
    algorithm: "kPlate140",
    values: &[
        ("input", 1.0),
        ("derez", 1.0),
        ("predlay", 0.0),
        ("wetness", 1.0),
    ],
    room: &[("regen", 0.05, 0.5)],
};

const KCATHEDRAL: AirwindowsSpace = AirwindowsSpace {
    algorithm: "kCathedral5",
    values: &[
        ("derez", 0.5),
        ("filter", 0.24),
        ("earlyrf", 0.5),
        ("positin", 0.5),
        ("drywet", 1.0),
    ],
    room: &[("regen", 0.25, 0.65)],
};

pub(crate) mod cloud {
    pub const EARLY_OUT: usize = 7;
    pub const TAP_ENABLED: usize = 9;
    pub const TAP_COUNT: usize = 10;
    pub const TAP_DECAY: usize = 11;
    pub const TAP_LENGTH: usize = 13;
    pub const EARLY_DIFFUSE_ENABLED: usize = 14;
    pub const EARLY_DIFFUSE_COUNT: usize = 15;
    pub const EARLY_DIFFUSE_DELAY: usize = 16;
    pub const EARLY_DIFFUSE_FEEDBACK: usize = 18;
    pub const LATE_MODE: usize = 20;
    pub const LATE_LINE_COUNT: usize = 21;
    pub const LATE_DIFFUSE_COUNT: usize = 23;
    pub const LATE_LINE_SIZE: usize = 24;
    pub const LATE_LINE_MOD_AMOUNT: usize = 25;
    pub const LATE_LINE_DECAY: usize = 28;
    pub const LATE_LINE_MOD_RATE: usize = 29;
    pub const LATE_DIFFUSE_FEEDBACK: usize = 30;
    pub const EQ_HIGH_SHELF_ENABLED: usize = 33;
    pub const EQ_LOWPASS_ENABLED: usize = 34;
    pub const EQ_HIGH_FREQ: usize = 36;
    pub const EQ_CUTOFF: usize = 37;
    pub const EQ_HIGH_GAIN: usize = 39;
    pub const COUNT: usize = 45;
}

use cloud::*;

// Ghost Note Audio's "Dark Plate" program (CloudSeedCore Programs.h), in vendor/cloudseed/Parameters.h order.
const DARK_PLATE: [f64; COUNT] = [
    1.0, 0.0, 0.0, 0.2347, 0.64, 0.2933, 0.0, 0.8, 0.8, 0.0, 0.196, 1.0,
    0.002, // TapPredelay ~0.26 ms: at 0 CloudSeed's pre-delay line outputs nothing (the effect's own pre-delay is used)
    0.9867, 0.0, 0.296, 0.3067, 0.1439, 0.7707, 0.2467, 1.0, 1.0, 1.0, 0.488, 0.4694, 0.272, 0.24,
    0.1468, 0.6346, 0.2293, 0.8507, 0.1667, 0.0, 1.0, 0.0, 0.388, 0.5134, 0.976, 0.556, 0.768, 0.0,
    0.334, 0.185, 0.2181, 0.3653,
];

pub struct CloudSpace {
    pub decay_s: f32,
    pub size_ms: f32,
    pub overrides: &'static [(usize, f64)],
}

impl CloudSpace {
    const fn new(decay_s: f32, size_ms: f32, overrides: &'static [(usize, f64)]) -> Self {
        Self {
            decay_s,
            size_ms,
            overrides,
        }
    }

    pub fn params(&self, room: f32) -> [f64; COUNT] {
        let mut params = DARK_PLATE;
        let offset = (room.clamp(0.0, 1.0) - 0.5) * 2.0;

        for (index, value) in self.overrides {
            params[*index] = *value;
        }

        params[LATE_LINE_DECAY] = decay_param(self.decay_s * libm::powf(2.0, offset));
        params[LATE_LINE_SIZE] = size_param(self.size_ms * libm::powf(1.25, offset));

        params
    }
}

// Inverse of CloudSeed's `0.05 + Resp3dec(x) * 59.95` seconds.
fn decay_param(seconds: f32) -> f64 {
    let response = ((seconds.clamp(0.05, 60.0) - 0.05) / 59.95) as f64;

    (libm::log10(response * 999.0 + 1.0) / 3.0).clamp(0.0, 1.0)
}

// Inverse of CloudSeed's `20 + Resp2dec(x) * 980` milliseconds.
fn size_param(milliseconds: f32) -> f64 {
    let response = ((milliseconds.clamp(20.0, 1000.0) - 20.0) / 980.0) as f64;

    (libm::log10(response * 99.0 + 1.0) / 2.0).clamp(0.0, 1.0)
}

const ROOM_SMALL: &[(usize, f64)] = &[
    (LATE_MODE, 0.0),
    (LATE_LINE_COUNT, 0.25),
    (LATE_DIFFUSE_COUNT, 0.3),
    (EARLY_DIFFUSE_ENABLED, 1.0),
    (EARLY_DIFFUSE_COUNT, 0.4),
    (EARLY_DIFFUSE_DELAY, 0.1),
    (EARLY_DIFFUSE_FEEDBACK, 0.6),
    (TAP_ENABLED, 1.0),
    (TAP_COUNT, 0.2),
    (TAP_LENGTH, 0.1),
    (TAP_DECAY, 0.9),
    (LATE_LINE_MOD_AMOUNT, 0.12),
    (EQ_HIGH_FREQ, 0.6),
    (EQ_HIGH_GAIN, 0.85),
];

const ROOM_WARM: &[(usize, f64)] = &[
    (LATE_MODE, 0.0),
    (LATE_LINE_COUNT, 0.35),
    (LATE_DIFFUSE_COUNT, 0.4),
    (EARLY_DIFFUSE_ENABLED, 1.0),
    (EARLY_DIFFUSE_COUNT, 0.45),
    (EARLY_DIFFUSE_DELAY, 0.15),
    (EARLY_DIFFUSE_FEEDBACK, 0.65),
    (TAP_ENABLED, 1.0),
    (TAP_COUNT, 0.25),
    (TAP_LENGTH, 0.15),
    (TAP_DECAY, 0.85),
    (LATE_LINE_MOD_AMOUNT, 0.15),
    (EQ_HIGH_FREQ, 0.42),
    (EQ_HIGH_GAIN, 0.6),
    (EQ_LOWPASS_ENABLED, 1.0),
    (EQ_CUTOFF, 0.62),
];

const STUDIO: &[(usize, f64)] = &[
    (LATE_MODE, 0.0),
    (LATE_LINE_COUNT, 0.5),
    (EARLY_DIFFUSE_ENABLED, 1.0),
    (EARLY_DIFFUSE_COUNT, 0.5),
    (EARLY_DIFFUSE_DELAY, 0.2),
    (EARLY_DIFFUSE_FEEDBACK, 0.7),
    (TAP_ENABLED, 1.0),
    (TAP_COUNT, 0.3),
    (TAP_LENGTH, 0.2),
    (TAP_DECAY, 0.8),
    (LATE_LINE_MOD_AMOUNT, 0.18),
    (EQ_HIGH_FREQ, 0.55),
    (EQ_HIGH_GAIN, 0.8),
];

const PLATE_BRIGHT: &[(usize, f64)] = &[
    (EARLY_OUT, 0.0),
    (EQ_HIGH_SHELF_ENABLED, 0.0),
    (LATE_DIFFUSE_COUNT, 0.6),
    (LATE_DIFFUSE_FEEDBACK, 0.8),
    (LATE_LINE_MOD_AMOUNT, 0.2),
];

const PLATE_DARK: &[(usize, f64)] = &[(EARLY_OUT, 0.0)];

const HALL: &[(usize, f64)] = &[
    (LATE_MODE, 0.0),
    (LATE_LINE_COUNT, 0.6),
    (LATE_DIFFUSE_COUNT, 0.7),
    (EARLY_DIFFUSE_ENABLED, 1.0),
    (EARLY_DIFFUSE_COUNT, 0.6),
    (EARLY_DIFFUSE_DELAY, 0.35),
    (EARLY_DIFFUSE_FEEDBACK, 0.75),
    (TAP_ENABLED, 1.0),
    (TAP_COUNT, 0.35),
    (TAP_LENGTH, 0.35),
    (TAP_DECAY, 0.75),
    (EARLY_OUT, 0.7),
    (LATE_LINE_MOD_AMOUNT, 0.3),
    (EQ_HIGH_FREQ, 0.45),
    (EQ_HIGH_GAIN, 0.75),
];

const CATHEDRAL: &[(usize, f64)] = &[
    (LATE_MODE, 1.0),
    (LATE_DIFFUSE_COUNT, 0.85),
    (EARLY_DIFFUSE_ENABLED, 1.0),
    (EARLY_DIFFUSE_COUNT, 0.7),
    (EARLY_DIFFUSE_DELAY, 0.6),
    (EARLY_DIFFUSE_FEEDBACK, 0.8),
    (TAP_ENABLED, 1.0),
    (TAP_COUNT, 0.45),
    (TAP_LENGTH, 0.7),
    (TAP_DECAY, 0.7),
    (EARLY_OUT, 0.65),
    (LATE_LINE_MOD_AMOUNT, 0.35),
    (EQ_HIGH_FREQ, 0.4),
    (EQ_HIGH_GAIN, 0.65),
    (EQ_LOWPASS_ENABLED, 1.0),
    (EQ_CUTOFF, 0.62),
];

const AMBIENT_WASH: &[(usize, f64)] = &[
    (EARLY_OUT, 0.0),
    (LATE_DIFFUSE_COUNT, 1.0),
    (LATE_DIFFUSE_FEEDBACK, 0.9),
    (LATE_LINE_MOD_AMOUNT, 0.6),
    (LATE_LINE_MOD_RATE, 0.4),
    (EQ_HIGH_FREQ, 0.38),
    (EQ_HIGH_GAIN, 0.55),
    (EQ_LOWPASS_ENABLED, 1.0),
    (EQ_CUTOFF, 0.55),
];

const SHIMMERLESS_PAD: &[(usize, f64)] = &[
    (EARLY_OUT, 0.0),
    (LATE_DIFFUSE_COUNT, 1.0),
    (LATE_DIFFUSE_FEEDBACK, 0.9),
    (LATE_LINE_MOD_AMOUNT, 0.45),
    (EQ_HIGH_FREQ, 0.35),
    (EQ_HIGH_GAIN, 0.7),
    (EQ_LOWPASS_ENABLED, 1.0),
    (EQ_CUTOFF, 0.68),
];
