use crate::plan::{InsertPlan, TrackPlan};

pub(super) fn scratch_track() -> TrackPlan {
    let point = |frame: u64, value: f32| serde_json::json!({ "frame": frame, "value": value });
    let params = serde_json::json!({
        "sources": ["fixture-kit/samples/k.wav"],
        "cues": [{ "frame": 24_000, "source": 0, "position": 0.0 }, { "frame": 96_000, "source": 0, "position": 1_200.0 }],
        "motion": [point(24_000, 0.0), point(30_000, 1.6), point(36_000, 0.0), point(42_000, -1.4), point(48_000, 0.0), point(96_000, -6.0), point(120_000, 0.0)],
        "fader": [point(24_000, 1.0), point(40_000, 1.0), point(40_100, 0.0), point(44_000, 0.0), point(44_100, 1.0), point(120_000, 1.0), point(120_200, 0.0)],
    });
    let stop = serde_json::to_value(crate::fx::TapestopParams {
        stops: vec![crate::fx::TapestopStop {
            at_frame: 100_000,
            length_frames: 12_000,
        }],
        curve: 1.5,
    })
    .expect("tape stop");

    TrackPlan {
        id: "sc".into(),
        instrument: crate::plan::InstrumentPlan {
            kind: crate::vinyl::VINYL.into(),
            gain_db: -6.0,
            params,
        },
        gain_db: -7.0,
        pan: 0.0,
        mute: false,
        solo: false,
        bus: "music".into(),
        sends: Vec::new(),
        inserts: vec![InsertPlan {
            kind: crate::fx::TAPESTOP.into(),
            params: stop,
        }],
    }
}
