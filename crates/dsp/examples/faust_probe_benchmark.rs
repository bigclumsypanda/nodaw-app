use std::time::Instant;

use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::InstrumentPlan;
use nodaw_dsp::synth::{synth_plan, SynthFilterMode, SynthFilterParams, SynthParams};
use nodaw_dsp::traits::{InstrumentFactory, SplitEvent, SplitEventKind};

const RATE: f32 = 48_000.0;
const SECONDS: usize = 20;
const BLOCK: usize = 256;
const NOTE_FRAMES: usize = 24_000;
const HOLD_FRAMES: usize = 19_200;

fn cost(name: &str, plan: &InstrumentPlan, voices: u8) {
    let mut instrument = DefaultInstrumentFactory::default()
        .create(plan, RATE)
        .expect("instrument");
    let frames = SECONDS * 48_000;
    let mut out = vec![0.0f32; BLOCK * 2];
    let mut id = 0u64;
    let mut worst = 0f64;
    let started = Instant::now();

    for block in 0..frames / BLOCK {
        let start = block * BLOCK;
        let mut events = Vec::new();

        for frame in start..start + BLOCK {
            let position = frame % NOTE_FRAMES;

            if position == 0 || position == HOLD_FRAMES {
                for voice in 0..voices {
                    let pitch = 50 + ((frame / NOTE_FRAMES) % 12) as u8 + voice * 4;
                    let kind = if position == 0 {
                        id += 1;
                        SplitEventKind::NoteOn {
                            id: id * 8 + u64::from(voice),
                            pitch,
                            velocity: 100,
                            articulation: nodaw_dsp::plan::Articulation::Normal,
                            glide: false,
                        }
                    } else {
                        SplitEventKind::NoteOff {
                            id: id * 8 + u64::from(voice),
                            pitch,
                        }
                    };

                    events.push(SplitEvent {
                        frame: frame - start,
                        kind,
                    });
                }
            }
        }

        let block_started = Instant::now();

        instrument.render(&events, &mut out, RATE);
        worst = worst.max(block_started.elapsed().as_secs_f64());
    }

    let ns_per_frame = started.elapsed().as_secs_f64() * 1e9 / frames as f64;

    println!(
        "{{\"instrument\":\"{name}\",\"voices\":{voices},\"nsPerFrame\":{ns_per_frame:.1},\"cpuPercentOfOneCore\":{:.3},\"worstBlockUs\":{:.1}}}",
        ns_per_frame * 48_000.0 / 1e7,
        worst * 1e6
    );
}

fn synth(mode: Option<SynthFilterMode>) -> InstrumentPlan {
    synth_plan(
        SynthParams {
            filter: SynthFilterParams {
                cutoff_hz: 900.0,
                resonance: 2.5,
                mode,
                ..SynthFilterParams::default()
            },
            unison: 2,
            ..SynthParams::default()
        },
        -8.0,
    )
}

fn main() {
    for (name, bytes) in [
        (
            "ladder",
            std::mem::size_of::<nodaw_dsp::faust_gen::ladder::FaustLadder>(),
        ),
        (
            "jpverb",
            std::mem::size_of::<nodaw_dsp::faust_gen::jpverb::FaustJpverb>(),
        ),
    ] {
        println!("{{\"dsp\":\"{name}\",\"bytesPerInstance\":{bytes}}}");
    }

    cost("synth/svf", &synth(None), 4);
    cost("synth/ladder", &synth(Some(SynthFilterMode::Ladder)), 4);
}
