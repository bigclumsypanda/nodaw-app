use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::patch::{parse_patch_text, patch_plan, MacroCurve, PatchTextError};
use nodaw_dsp::plan::*;

const PAD: &str = r#"
# warm pad
osc saw level=0.5
osc saw level=0.35 fine=9
filter lp cutoff=900 res=1.1
env fenv a=0.6 d=0.8 s=0.6 r=0.9 -> filter.cutoff amount=2.2
env amp a=0.4 d=0.5 s=0.85 r=0.9 -> amp
lfo wobble shape=sine rate=0.5 -> filter.cutoff amount=0.5
gain level=0.9
"#;

const PLUCK: &str = r#"
osc saw level=0.8
noise level=0.1
filter lp cutoff=400 res=1.4
env fenv a=0.002 d=0.12 s=0.0 r=0.1 -> filter.cutoff amount=3.2
env amp a=0.002 d=0.18 s=0.0 r=0.12 -> amp
gain level=0.9
"#;

const RISER: &str = r#"
osc saw level=0.6
noise level=0.15
filter hp cutoff=400 res=1.0
env rise a=2.5 d=0.5 s=1.0 r=0.4 -> pitch amount=12
env fenv a=2.0 d=0.6 s=1.0 r=0.5 -> filter.cutoff amount=3
env amp a=0.8 d=0.5 s=1.0 r=0.6 -> amp
lfo trem shape=sine rate=6 -> gain.level amount=0.3
gain level=0.8
"#;

const DRONE: &str = r#"
osc sine level=0.5
osc saw level=0.2 oct=-1
filter lp cutoff=700 res=1.6
env amp a=1.5 d=0.5 s=0.9 r=1.5 -> amp
lfo drift shape=triangle rate=0.15 -> pitch amount=0.25
lfo sweep shape=sine rate=0.08 -> filter.cutoff amount=1.2
gain level=0.85
"#;

const BELL: &str = r#"
osc sine level=0.6
osc sine level=0.25 oct=1 fine=35
osc sine level=0.15 oct=2 fine=-20
filter lp cutoff=6000 res=0.8
env amp a=0.001 d=1.4 s=0.0 r=0.6 -> amp
env fenv a=0.001 d=0.3 s=0.0 r=0.2 -> filter.cutoff amount=2
delay frames=9600 mix=0.25 feedback=0.35
gain level=0.8
"#;

fn patch_plan_of(text: &str, pitch: u8, velocity: u8, release_at: Option<u64>) -> RenderPlan {
    let params = parse_patch_text(text).expect("patch parses");
    let mut events = vec![PlanEvent {
        frame: 0,
        kind: PlanEventKind::NoteOn {
            track: "patch".into(),
            id: 1,
            pitch,
            velocity,
            articulation: None,
            glide: false,
        },
    }];

    if let Some(frame) = release_at {
        events.push(PlanEvent {
            frame,
            kind: PlanEventKind::NoteOff {
                track: "patch".into(),
                id: 1,
                pitch,
            },
        });
    }

    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: INTERNAL_SAMPLE_RATE as u64 * 4,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "patch".into(),
            instrument: patch_plan(params, 0.0),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "patch-test".into(),
    }
}

fn patch_render(text: &str, frames: usize) -> Vec<f32> {
    let plan = patch_plan_of(text, 60, 100, Some(INTERNAL_SAMPLE_RATE as u64 * 2));
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    output
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

#[test]
fn five_hand_written_patches_compile_and_render() {
    for (name, text) in [
        ("pad", PAD),
        ("pluck", PLUCK),
        ("riser", RISER),
        ("drone", DRONE),
        ("bell", BELL),
    ] {
        let output = patch_render(text, 96_000);

        assert!(output.iter().all(|sample| sample.is_finite()), "{name}");
        assert!(peak(&output) > 0.005, "{name} rendered silence");
        assert!(peak(&output) <= 4.0, "{name} exceeded the ceiling");
    }
}

#[test]
fn patch_rendering_is_block_size_invariant() {
    let plan = patch_plan_of(PAD, 55, 110, None);
    let frames = 48_000;
    let single = nodaw_dsp::testing::render_block_plan(&plan, frames, &[1]);
    let uniform = nodaw_dsp::testing::render_block_plan(&plan, frames, &[256]);
    let jittered = nodaw_dsp::testing::render_block_plan(&plan, frames, &[64, 1_000, 7, 333]);

    assert_eq!(
        nodaw_dsp::testing::checksum(&single),
        nodaw_dsp::testing::checksum(&uniform)
    );
    assert_eq!(
        nodaw_dsp::testing::checksum(&uniform),
        nodaw_dsp::testing::checksum(&jittered)
    );
}

#[test]
fn invalid_patches_return_actionable_errors() {
    let cases: [(&str, &str); 12] = [
        ("oscilator saw", "unknown node kind"),
        ("osc saw cutoff=100", "unknown `osc` parameter"),
        ("filter lp cutoff=30000", "cutoffHz must be within"),
        ("env amp a=0.1", "needs a target"),
        ("mix with=ghost level=0.5", "mix source"),
        ("osc pad\nosc pad", "duplicate patch node id"),
        (
            "mix bad with=osc2\nosc saw\nosc saw",
            "must be an earlier node",
        ),
        ("osc saw\nmix self with=mix1", "must be an earlier node"),
        ("distortion drive=1.5", "drive must be within 0..1"),
        ("chorus rate=0.001", "rateHz must be within 0.01..10"),
        ("reverb room=1.5", "room must be within 0..1"),
        ("distortion wobble=0.2", "unknown `distortion` parameter"),
    ];

    for (text, expected) in cases {
        let error = parse_patch_text(text).expect_err(text);

        assert!(
            error.to_string().contains(expected),
            "`{text}`: expected `{expected}`, got `{error}`"
        );
    }

    let error: PatchTextError = parse_patch_text("").expect_err("empty");
    assert!(error.to_string().contains("no nodes"), "{error}");

    let error = parse_patch_text("osc bad\u{0}id").expect_err("control char");

    assert!(error.to_string().contains("must be"), "{error}");
}

const DISTORTION: &str = r#"
osc saw level=0.6
distortion drive=0.7 tone=0.4 mix=0.8
gain level=0.8
"#;

const ZZFX: &str = r#"
zzfx zap v=1 freq=440 shape=1 attack=0.001 sustain=0.02 release=0.05
filter lp cutoff=4000 res=1.0
gain level=0.8
"#;

const CHORUS: &str = r#"
osc saw level=0.6
chorus rate=1.2 depth=0.5 mix=0.5
gain level=0.8
"#;

const REVERB: &str = r#"
osc saw level=0.6
reverb room=0.7 damp=0.4 mix=0.4
gain level=0.8
"#;

const FREE_ROUTE: &str = r#"
osc saw level=0.5
filter lp cutoff=700 res=1.3
mix blend with=osc1 level=0.6
filter lp cutoff=2500 res=0.9
gain level=0.8
"#;

const PLAIN_ROUTE: &str = r#"
osc saw level=0.5
filter lp cutoff=700 res=1.3
filter lp cutoff=2500 res=0.9
gain level=0.8
"#;

const PROCESSOR_ROUTE: &str = r#"
osc saw level=0.5
filter lp cutoff=700 res=1.3
mix blend with=filter1 level=0.5
gain level=0.8
"#;

#[test]
fn mix_routes_any_earlier_node_output() {
    let routed = patch_render(FREE_ROUTE, 48_000);
    let plain = patch_render(PLAIN_ROUTE, 48_000);

    assert!(routed.iter().all(|sample| sample.is_finite()));
    assert!(peak(&routed) > 0.005, "routed patch rendered silence");
    assert_ne!(
        nodaw_dsp::testing::checksum(&routed),
        nodaw_dsp::testing::checksum(&plain),
        "free routing must change the rendered signal"
    );

    let processor = patch_render(PROCESSOR_ROUTE, 48_000);

    assert!(processor.iter().all(|sample| sample.is_finite()));
    assert!(
        peak(&processor) > 0.005,
        "processor routing rendered silence"
    );
    assert_ne!(
        nodaw_dsp::testing::checksum(&processor),
        nodaw_dsp::testing::checksum(&plain),
        "routing a processor output must change the rendered signal"
    );
}

#[test]
fn new_node_kinds_render_and_stay_block_size_invariant() {
    for (name, text) in [
        ("distortion", DISTORTION),
        ("chorus", CHORUS),
        ("reverb", REVERB),
        ("zzfx", ZZFX),
    ] {
        let output = patch_render(text, 48_000);

        assert!(output.iter().all(|sample| sample.is_finite()), "{name}");
        assert!(peak(&output) > 0.005, "{name} rendered silence");
        assert!(peak(&output) <= 4.0, "{name} exceeded the ceiling");

        let plan = patch_plan_of(text, 55, 110, None);
        let frames = 48_000;
        let single = nodaw_dsp::testing::render_block_plan(&plan, frames, &[1]);
        let uniform = nodaw_dsp::testing::render_block_plan(&plan, frames, &[256]);
        let jittered = nodaw_dsp::testing::render_block_plan(&plan, frames, &[64, 1_000, 7, 333]);

        assert_eq!(
            nodaw_dsp::testing::checksum(&single),
            nodaw_dsp::testing::checksum(&uniform),
            "{name} is not block-size invariant"
        );
        assert_eq!(
            nodaw_dsp::testing::checksum(&uniform),
            nodaw_dsp::testing::checksum(&jittered),
            "{name} is not block-size invariant"
        );
    }
}

#[test]
fn zzfx_node_is_a_note_independent_source_and_mix_taps_it() {
    use nodaw_dsp::patch::PatchNode;
    use nodaw_dsp::zzfx::{ZzfxParams, DEFAULT_ZZFX};

    let bare = parse_patch_text("zzfx").expect("bare zzfx");

    let PatchNode::Zzfx { params, .. } = &bare.nodes[0] else {
        panic!("expected a zzfx node");
    };

    assert_eq!(*params, ZzfxParams::default());
    assert_eq!(bare.estimated_cost(), 3);

    let aliased =
        parse_patch_text("zzfx zap v=2 rnd=0.1 freq=660 wave=2 curve=1 JUMP=100").expect("aliases");

    let PatchNode::Zzfx { params, .. } = &aliased.nodes[0] else {
        panic!("expected a zzfx node");
    };

    assert_eq!(params.volume, 2.0);
    assert_eq!(params.randomness, 0.1);
    assert_eq!(params.frequency, 660.0);
    assert_eq!(params.shape, 2.0);
    assert_eq!(params.shape_curve, 1.0);
    assert_eq!(params.pitch_jump, 100.0);
    assert_eq!(params.to_array()[2], 660.0);

    let rendered = patch_render(ZZFX, 48_000);

    assert!(rendered.iter().all(|sample| sample.is_finite()));
    assert!(peak(&rendered) > 0.005, "zzfx rendered silence");
    assert!(peak(&rendered) <= 4.0);

    let routed = nodaw_dsp::testing::checksum(&patch_render(
        "zzfx zap freq=440\nmix m1 with=zap level=0.5\ngain level=0.5",
        24_000,
    ));
    let direct =
        nodaw_dsp::testing::checksum(&patch_render("zzfx zap freq=440\ngain level=0.5", 24_000));

    assert_ne!(
        routed, direct,
        "tapping the zzfx output must change the mix"
    );

    let PatchNode::Zzfx { params, .. } = &bare.nodes[0] else {
        panic!("expected a zzfx node");
    };

    assert_eq!(params.to_array(), DEFAULT_ZZFX);

    let partial: nodaw_dsp::patch::params::PatchParams =
        serde_json::from_str(r#"{"nodes":[{"kind":"zzfx","id":"zap"}]}"#).expect("partial zzfx");

    let PatchNode::Zzfx { params, .. } = &partial.nodes[0] else {
        panic!("expected a zzfx node");
    };

    assert_eq!(*params, ZzfxParams::default());
}

#[test]
fn zzfx_node_validation_names_the_node_and_field() {
    let cases: [(&str, &str); 4] = [
        (
            "zzfx zap freq=10",
            "patch node `zap`: zzfx frequency must be within 20..20000",
        ),
        ("zzfx zap shape=1.5", "shape=1.5 must be a whole number"),
        ("zzfx zap wobble=1", "unknown `zzfx` parameter `wobble`"),
        (
            "zzfx zap v=6",
            "patch node `zap`: zzfx volume must be within 0..5",
        ),
    ];

    for (text, expected) in cases {
        let error = parse_patch_text(text).expect_err(text);

        assert!(
            error.to_string().contains(expected),
            "`{text}`: expected `{expected}`, got `{error}`"
        );
    }
}

#[test]
fn effect_targets_accept_env_and_lfo_modulation() {
    let text = r#"
osc saw level=0.6
distortion drive=0.2 tone=0.4 mix=0.8
chorus rate=1.2 depth=0.2 mix=0.5
reverb room=0.6 damp=0.4 mix=0.2
env driveenv a=0.01 d=0.2 s=1.0 r=0.3 -> drive amount=0.5
lfo depthlfo shape=sine rate=4 -> depth amount=0.3
lfo mixlfo shape=sine rate=2 -> reverb amount=0.2
gain level=0.8
"#;
    let modulated = patch_render(text, 48_000);
    let base = patch_render(DISTORTION, 48_000);

    assert!(modulated.iter().all(|sample| sample.is_finite()));
    assert!(peak(&modulated) > 0.005, "modulated patch rendered silence");
    assert_ne!(
        nodaw_dsp::testing::checksum(&modulated),
        nodaw_dsp::testing::checksum(&base),
        "modulation must change the rendered signal"
    );
}

#[test]
fn param_declarations_parse_and_validate() {
    let text = r#"
osc saw level=0.7
filter lp cutoff=1200 res=1
param bright = filter1.cutoffHz range=400..6000 curve=exp default=2000
param wobble = osc1.level range=0..1
"#;
    let params = parse_patch_text(text).expect("macros parse");

    assert_eq!(params.macros.len(), 2);

    let bright = &params.macros[0];

    assert_eq!(bright.name, "bright");
    assert_eq!(bright.node, "filter1");
    assert_eq!(bright.param, "cutoffHz");
    assert_eq!(bright.min, 400.0);
    assert_eq!(bright.max, 6000.0);
    assert_eq!(bright.curve, MacroCurve::Exp);
    assert_eq!(bright.default, 2000.0);

    let wobble = &params.macros[1];

    assert_eq!(wobble.curve, MacroCurve::Linear);
    assert_eq!(wobble.default, 0.7);

    let value = serde_json::to_value(&params).expect("serialize");

    assert_eq!(value["macros"].as_array().map(Vec::len), Some(2));
}

#[test]
fn bad_param_declarations_return_actionable_errors() {
    let cases: [(&str, &str); 10] = [
        (
            "osc saw\nparam x = filter1.cutoff range=1..2",
            "does not exist",
        ),
        (
            "osc saw\nparam x = osc1.pitch range=1..2",
            "has no settable field `pitch` (settable: level)",
        ),
        ("osc saw\nparam x = osc1.level range=2..1", "min < max"),
        ("osc saw\nparam x = osc1.level", "needs `range=min..max`"),
        (
            "osc saw\nparam x = osc1.level range=0..1\nparam x = osc1.level range=0..1",
            "duplicate patch macro name",
        ),
        (
            "osc saw\nparam x = osc1.level range=0..1 curve=exp",
            "exp curve needs positive range bounds",
        ),
        (
            "osc saw\nparam x = osc1.level range=0..1 default=2",
            "default 2 must be within 0..1",
        ),
        (
            "osc saw\nparam 1x = osc1.level range=0..1",
            "must match ^[A-Za-z_]",
        ),
        (
            "osc saw\nparam x = osc1.level range=0..1 curve=log",
            "unknown curve `log`",
        ),
        (
            "osc saw\nparam x = osc1.level range=0..1 wobble=1",
            "unknown parameter `wobble`",
        ),
    ];

    for (text, expected) in cases {
        let error = parse_patch_text(text).expect_err(text);

        assert!(
            error.to_string().contains(expected),
            "`{text}`: expected `{expected}`, got `{error}`"
        );
    }
}

#[test]
fn vary_declarations_parse_and_validate() {
    let text = r#"
osc saw level=0.7
filter lp cutoff=1200 res=1
env amp a=0.01 d=0.2 s=0.5 r=0.3 -> amp
vary osc1.fineCents range=-30..30
vary filter1.cutoffHz range=800..2400
vary amp.decayS range=0.1..0.4
"#;
    let params = parse_patch_text(text).expect("varies parse");

    assert_eq!(params.varies.len(), 3);
    assert_eq!(params.varies[0].node, "osc1");
    assert_eq!(params.varies[0].param, "fineCents");
    assert_eq!(params.varies[0].min, -30.0);
    assert_eq!(params.varies[0].max, 30.0);
    assert_eq!(params.varies[1].param, "cutoffHz");
    assert_eq!(params.varies[2].node, "amp");

    assert_eq!(params.nodes.len(), 3);

    let value = serde_json::to_value(&params).expect("serialize");

    assert_eq!(value["varies"].as_array().map(Vec::len), Some(3));

    let plain = parse_patch_text("osc saw").expect("plain");

    assert!(plain.varies.is_empty());
}

#[test]
fn bad_vary_declarations_return_actionable_errors() {
    let cases: [(&str, &str); 7] = [
        (
            "osc saw\nvary filter1.cutoffHz range=1..2",
            "node `filter1` does not exist",
        ),
        (
            "osc saw\nvary osc1.pitch range=1..2",
            "has no numeric field `pitch` (fields: level, octave, semitone, fineCents, pulseWidth)",
        ),
        ("osc saw\nvary osc1.level range=2..1", "min < max"),
        ("osc saw\nvary osc1.level", "needs `range=min..max`"),
        ("osc saw\nvary osc1 range=1..2", "must be `<node>.<param>`"),
        (
            "osc saw\nvary osc1.level wobble=1",
            "unknown parameter `wobble` (range)",
        ),
        (
            "osc saw\nvary osc1.level range=x..2",
            "range min=x is not a number",
        ),
    ];

    for (text, expected) in cases {
        let error = parse_patch_text(text).expect_err(text);

        assert!(
            error.to_string().contains(expected),
            "`{text}`: expected `{expected}`, got `{error}`"
        );
    }
}

#[test]
fn patch_cost_estimate_caps_the_graph() {
    let heavy = format!("osc saw\n{}", "reverb room=0.5\n".repeat(13));
    let error = parse_patch_text(&heavy).expect_err("cost");

    assert!(
        error
            .to_string()
            .contains("patch cost estimate 54 exceeds 48"),
        "{error}"
    );

    let params = parse_patch_text("osc saw\nreverb room=0.5\nchorus rate=1\n").expect("valid");

    assert_eq!(params.estimated_cost(), 1 + 4 + 3 + 1);
}
