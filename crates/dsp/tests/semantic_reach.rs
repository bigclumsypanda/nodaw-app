use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::RenderPlan;

const RATE: f32 = 48_000.0;

#[derive(serde::Deserialize)]
struct Fixture {
    cases: Vec<Case>,
}

#[derive(serde::Deserialize)]
struct Case {
    id: String,
    plan: RenderPlan,
}

fn fixture() -> Fixture {
    serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/semantic-reach.fixture.json"
    ))
    .expect("semantic reach fixture parses")
}

fn case<'a>(fixture: &'a Fixture, id: &str) -> &'a Case {
    fixture
        .cases
        .iter()
        .find(|case| case.id == id)
        .unwrap_or_else(|| panic!("fixture case {id} exists"))
}

fn render(case: &Case) -> Vec<f32> {
    let mut plan = case.plan.clone();

    plan.master.inserts.clear();
    plan.master.gain_db = 0.0;

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("reach plan");
    let mut output = vec![0.0f32; plan.duration_frames as usize * 2];

    engine.process(&mut output);

    output
}

fn rms(samples: &[f32]) -> f32 {
    let sum: f64 = samples
        .iter()
        .map(|sample| (*sample as f64) * (*sample as f64))
        .sum();

    (sum / samples.len().max(1) as f64).sqrt() as f32
}

fn db(value: f32) -> f32 {
    20.0 * value.max(1.0e-12).log10()
}

fn tail_db(samples: &[f32]) -> f32 {
    let from = 3 * RATE as usize * 2;
    let to = samples.len().min(4 * RATE as usize * 2);

    db(rms(&samples[from.min(samples.len())..to]))
}

fn difference_db(left: &[f32], right: &[f32]) -> f32 {
    let difference: Vec<f32> = left
        .iter()
        .zip(right)
        .map(|(left, right)| left - right)
        .collect();

    db(rms(&difference) / rms(left).max(1.0e-12))
}

#[test]
fn echo_is_reachable_from_the_score() {
    let fixture = fixture();
    let off = render(case(&fixture, "echo-off"));
    let on = render(case(&fixture, "echo-on"));
    let off_tail = tail_db(&off);
    let on_tail = tail_db(&on);
    let difference = difference_db(&off, &on);

    println!(
        "[nodaw] echo: tail {off_tail:.1} -> {on_tail:.1} dB ({:+.1} dB), difference {difference:+.1} dB",
        on_tail - off_tail
    );

    assert!(
        on_tail >= off_tail + 2.0,
        "the echo added only {:+.1} dB of tail",
        on_tail - off_tail
    );
    assert!(
        difference >= -10.0,
        "the echo is inaudible at {difference:+.1} dB"
    );
}

fn window_db(samples: &[f32], from: f32, to: f32) -> f32 {
    let start = ((from * RATE) as usize * 2).min(samples.len());
    let end = ((to * RATE) as usize * 2).min(samples.len());

    db(rms(&samples[start..end]))
}

#[test]
fn the_room_bus_is_reachable_and_short() {
    let fixture = fixture();
    let off = render(case(&fixture, "room-off"));
    let room = render(case(&fixture, "room-on"));
    let tail = render(case(&fixture, "tail-on"));
    let early = |samples: &[f32]| window_db(samples, 0.6, 0.75);
    let late = |samples: &[f32]| window_db(samples, 0.9, 1.05);
    let room_drop = early(&room) - late(&room);
    let tail_drop = early(&tail) - late(&tail);
    let difference = difference_db(&off, &room);

    println!(
        "[nodaw] room: after the note {:.1} -> {:.1} dB (long tail {:.1}); decay over 0.3 s: room {room_drop:.1} dB, long tail {tail_drop:.1} dB; difference {difference:+.1} dB",
        early(&off),
        early(&room),
        early(&tail)
    );

    assert!(
        early(&room) >= early(&off) + 20.0,
        "the room added only {:+.1} dB after the note",
        early(&room) - early(&off)
    );
    assert!(
        difference >= -25.0,
        "the room is inaudible at {difference:+.1} dB"
    );
    assert!(
        room_drop >= tail_drop + 12.0,
        "the room decays like the long tail ({room_drop:.1} vs {tail_drop:.1} dB)"
    );
}

#[test]
fn every_fx_bus_reverb_engine_is_reachable() {
    let fixture = fixture();
    let default = render(case(&fixture, "reverb-default"));
    let mut problems = Vec::new();

    println!("[nodaw] reverb default: tail {:.1} dB", tail_db(&default));

    for name in ["fdn", "galactic"] {
        let samples = render(case(&fixture, &format!("reverb-{name}")));
        let difference = difference_db(&default, &samples);

        println!(
            "[nodaw] reverb {name}: tail {:.1} dB, difference vs default {difference:+.1} dB",
            tail_db(&samples)
        );

        if difference < -20.0 || tail_db(&samples) < -80.0 {
            problems.push(format!(
                "{name}: tail {:.1} dB, difference {difference:+.1} dB",
                tail_db(&samples)
            ));
        }
    }

    assert!(
        tail_db(&default) >= -80.0,
        "the default space produced a silent tail"
    );
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}
