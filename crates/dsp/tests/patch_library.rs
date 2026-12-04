use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::patch::{parse_patch_text, patch_plan, MAX_PATCH_COST};
use nodaw_dsp::plan::*;
use nodaw_dsp::safety::SAFETY_CEILING;

const BASS: &str = r#"
osc saw level=0.6
osc saw level=0.3 oct=-1
filter lp cutoff=700 res=1.3
env fenv a=0.005 d=0.2 s=0.2 r=0.15 -> filter.cutoff amount=2.2
env amp a=0.005 d=0.25 s=0.6 r=0.2 -> amp
distortion drive=0.4 tone=0.3 mix=0.6
gain level=0.9
"#;

const PAD: &str = r#"
osc saw level=0.5
osc saw level=0.35 fine=9
filter lp cutoff=900 res=1.1
env fenv a=0.6 d=0.8 s=0.6 r=0.9 -> filter.cutoff amount=2.2
env amp a=0.4 d=0.5 s=0.85 r=0.9 -> amp
lfo wobble shape=sine rate=0.5 -> filter.cutoff amount=0.5
chorus rate=0.6 depth=0.4 mix=0.35
gain level=0.9
"#;

const LEAD: &str = r#"
osc pulse level=0.5
osc pulse level=0.25 fine=12 oct=1
filter lp cutoff=3000 res=1.0
env amp a=0.01 d=0.3 s=0.7 r=0.3 -> amp
env fenv a=0.02 d=0.4 s=0.4 r=0.3 -> filter.cutoff amount=2
distortion drive=0.35 tone=0.5 mix=0.5
delay frames=9600 mix=0.2 feedback=0.25
gain level=0.85
"#;

const KEYS: &str = r#"
osc triangle level=0.6
osc sine level=0.25 oct=1
filter lp cutoff=2200 res=0.9
env amp a=0.01 d=0.5 s=0.4 r=0.5 -> amp
chorus rate=1.2 depth=0.3 mix=0.3
gain level=0.85
"#;

const PLUCK: &str = r#"
osc saw level=0.8
noise level=0.1
filter lp cutoff=400 res=1.4
env fenv a=0.002 d=0.12 s=0.0 r=0.1 -> filter.cutoff amount=3.2
env amp a=0.002 d=0.18 s=0.0 r=0.12 -> amp
gain level=0.9
"#;

const BELL: &str = r#"
osc sine level=0.6
osc sine level=0.25 oct=1 fine=35
osc sine level=0.15 oct=2 fine=-20
filter lp cutoff=6000 res=0.8
env amp a=0.001 d=1.4 s=0.0 r=0.6 -> amp
env fenv a=0.001 d=0.3 s=0.0 r=0.2 -> filter.cutoff amount=2
reverb room=0.6 damp=0.5 mix=0.3
delay frames=9600 mix=0.2 feedback=0.3
gain level=0.8
"#;

const RISER: &str = r#"
osc saw level=0.6
noise level=0.15
filter hp cutoff=400 res=1.0
env rise a=2.5 d=0.5 s=1.0 r=0.4 -> pitch amount=12
env fenv a=2.0 d=0.6 s=1.0 r=0.5 -> filter.cutoff amount=3
env amp a=0.8 d=0.5 s=1.0 r=0.6 -> amp
lfo trem shape=sine rate=6 -> gain.level amount=0.3
reverb room=0.7 damp=0.4 mix=0.3
gain level=0.8
"#;

const IMPACT: &str = r#"
osc sine level=0.7 oct=-1
noise level=0.4
filter lp cutoff=300 res=1.2
env fenv a=0.001 d=0.08 s=0.0 r=0.1 -> filter.cutoff amount=4
env amp a=0.001 d=0.4 s=0.0 r=0.3 -> amp
distortion drive=0.6 tone=0.2 mix=0.7
reverb room=0.5 damp=0.6 mix=0.25
gain level=0.9
"#;

const NOISE_SWEEP: &str = r#"
noise level=0.5
filter bp cutoff=800 res=2.0
env sweep a=0.5 d=1.5 s=0.2 r=0.8 -> filter.cutoff amount=4
env amp a=0.05 d=1.0 s=0.5 r=0.8 -> amp
chorus rate=0.4 depth=0.5 mix=0.4
gain level=0.8
"#;

const DRONE: &str = r#"
osc sine level=0.5
osc saw level=0.2 oct=-1
filter lp cutoff=700 res=1.6
env amp a=1.5 d=0.5 s=0.9 r=1.5 -> amp
lfo drift shape=triangle rate=0.15 -> pitch amount=0.25
lfo sweep shape=sine rate=0.08 -> filter.cutoff amount=1.2
reverb room=0.8 damp=0.5 mix=0.4
gain level=0.85
"#;

const LIBRARY: [(&str, &str); 10] = [
    ("bass", BASS),
    ("pad", PAD),
    ("lead", LEAD),
    ("keys", KEYS),
    ("pluck", PLUCK),
    ("bell", BELL),
    ("fx riser", RISER),
    ("impact", IMPACT),
    ("noise sweep", NOISE_SWEEP),
    ("drone", DRONE),
];

const PATHOLOGICAL: &str = r#"
osc saw level=0.4
osc saw level=0.4 fine=7
osc saw level=0.4 fine=-7
osc saw level=0.4 oct=-1
noise level=0.2
noise level=0.2
noise level=0.2
noise level=0.2
osc sine level=0.3
osc sine level=0.3 oct=1
osc pulse level=0.3
osc pulse level=0.3 oct=-1
noise level=0.15
noise level=0.15
osc triangle level=0.3
osc triangle level=0.3 oct=1
filter lp cutoff=900 res=1.2
chorus rate=0.5 depth=0.4 mix=0.3
chorus rate=0.8 depth=0.5 mix=0.3
chorus rate=1.2 depth=0.6 mix=0.3
chorus rate=1.7 depth=0.3 mix=0.3
reverb room=0.6 damp=0.5 mix=0.3
reverb room=0.7 damp=0.4 mix=0.3
reverb room=0.8 damp=0.6 mix=0.3
reverb room=0.5 damp=0.3 mix=0.3
gain level=0.5
"#;

fn patch_plan_of(text: &str, release_at: Option<u64>) -> RenderPlan {
    let params = parse_patch_text(text).expect("patch parses");
    let mut events = vec![PlanEvent {
        frame: 0,
        kind: PlanEventKind::NoteOn {
            track: "patch".into(),
            id: 1,
            pitch: 60,
            velocity: 100,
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
                pitch: 60,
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
        hash: "patch-library-test".into(),
    }
}

fn patch_render(text: &str, frames: usize) -> Vec<f32> {
    let plan = patch_plan_of(text, Some(INTERNAL_SAMPLE_RATE as u64 * 2));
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
fn ten_patch_library_compiles_and_renders() {
    for (name, text) in LIBRARY {
        let output = patch_render(text, 96_000);

        assert!(output.iter().all(|sample| sample.is_finite()), "{name}");
        assert!(peak(&output) > 0.005, "{name} rendered silence");
        assert!(peak(&output) <= 4.0, "{name} exceeded the ceiling");
    }
}

#[test]
fn pathological_patch_stays_under_the_safety_ceiling() {
    let params = parse_patch_text(PATHOLOGICAL).expect("pathological patch parses");

    assert!(
        params.estimated_cost() <= MAX_PATCH_COST,
        "pathological patch cost {} exceeds the cap",
        params.estimated_cost()
    );

    let output = patch_render(PATHOLOGICAL, 96_000);

    assert!(
        output.iter().all(|sample| sample.is_finite()),
        "pathological patch produced non-finite samples"
    );
    assert!(
        peak(&output) <= SAFETY_CEILING,
        "pathological patch breached the safety ceiling: {}",
        peak(&output)
    );
    assert!(peak(&output) > 0.005, "pathological patch rendered silence");
}
