use crate::plan::InsertPlan;

pub(super) fn saturation_plan(drive_db: f32, tone: f32, mix: f32) -> InsertPlan {
    InsertPlan {
        kind: crate::fx::SATURATION.into(),
        params: crate::fx::params_value(&crate::fx::SaturationParams {
            drive_db,
            tone,
            mix,
        }),
    }
}

pub(super) fn transient_plan(attack: f32, sustain: f32, output_db: f32) -> InsertPlan {
    InsertPlan {
        kind: crate::fx::TRANSIENT.into(),
        params: crate::fx::params_value(&crate::fx::TransientParams {
            attack,
            sustain,
            output_db,
        }),
    }
}

pub(super) fn chorus_plan(
    voices: u32,
    rate_hz: f32,
    depth_ms: f32,
    spread: f32,
    mix: f32,
) -> InsertPlan {
    InsertPlan {
        kind: crate::fx::CHORUS.into(),
        params: crate::fx::params_value(&crate::fx::ChorusParams {
            voices,
            rate_hz,
            depth_ms,
            spread,
            mix,
        }),
    }
}

pub(super) fn reverb_plan(
    space: crate::fx::ReverbSpace,
    mix: f32,
    predelay_frames: u32,
) -> InsertPlan {
    InsertPlan {
        kind: crate::fx::REVERB.into(),
        params: crate::fx::params_value(&crate::fx::ReverbParams {
            space,
            room: 0.5,
            mix,
            predelay_frames,
            low_cut_hz: 180.0,
            high_cut_hz: 12_000.0,
        }),
    }
}

pub(super) fn sidechain_compressor_plan(source: &str) -> InsertPlan {
    InsertPlan {
        kind: crate::fx::COMPRESSOR.into(),
        params: crate::fx::params_value(&crate::fx::CompressorParams {
            threshold_db: -24.0,
            ratio: 4.0,
            attack_ms: 5.0,
            release_ms: 120.0,
            knee_db: 3.0,
            makeup_db: 0.0,
            mix: 1.0,
            sidechain: Some(source.into()),
            metered: None,
        }),
    }
}

pub(super) fn synced_delay_plan(sync: crate::fx::DelaySync, feedback: f32, mix: f32) -> InsertPlan {
    InsertPlan {
        kind: crate::fx::DELAY.into(),
        params: crate::fx::params_value(&crate::fx::DelayFxParams {
            feedback,
            mix,
            damping: 0.3,
            ping_pong: true,
            sync: Some(sync),
            bpm: 120.0,
            ..crate::fx::DelayFxParams::default()
        }),
    }
}

pub(super) fn sound_shaping_plans() -> Vec<InsertPlan> {
    let plan = |kind: &str, params: serde_json::Value| InsertPlan {
        kind: kind.into(),
        params,
    };

    vec![
        plan(
            crate::fx::GATE,
            serde_json::to_value(crate::fx::GateParams::default()).expect("gate"),
        ),
        plan(
            crate::fx::BITCRUSH,
            serde_json::to_value(crate::fx::BitcrushParams {
                amount: 0.5,
                ..crate::fx::BitcrushParams::default()
            })
            .expect("bitcrush"),
        ),
        plan(
            crate::fx::STUTTER,
            serde_json::to_value(crate::fx::StutterParams {
                mode: crate::fx::StutterMode::Repeat,
                depth: 0.0,
                ..crate::fx::StutterParams::default()
            })
            .expect("stutter"),
        ),
        plan(
            crate::fx::FILTER,
            serde_json::to_value(crate::fx::ChannelFilterParams::default()).expect("filter"),
        ),
    ]
}
