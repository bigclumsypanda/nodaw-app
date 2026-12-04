use std::sync::atomic::AtomicBool;
use std::time::Instant;

use nodaw_dsp::fx;
use nodaw_dsp::offline::{OfflineRenderOptions, OfflineRenderer};
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::traits::EffectFactory;

const RATE: f32 = 48_000.0;
const SECONDS: usize = 30;
const REPEATS: usize = 4;
const NS_PER_FRAME_BUDGET: f64 = 208.0;
const NS_PER_FRAME_REVERB_BUDGET: f64 = 2_080.0;

fn signal(frames: usize) -> Vec<f32> {
    let mut samples = vec![0.0f32; frames * 2];
    let mut noise = 0x1234_5678u32;

    for index in 0..frames {
        let time = index as f32 / RATE;
        let low = libm::sinf(core::f32::consts::TAU * 220.0 * time) * 0.25;
        let mid = libm::sinf(core::f32::consts::TAU * 440.0 * time) * 0.2;
        let high = libm::sinf(core::f32::consts::TAU * 3_000.0 * time) * 0.1;

        noise ^= noise << 13;
        noise ^= noise >> 17;
        noise ^= noise << 5;
        let hiss = (noise >> 8) as f32 / 8_388_608.0 - 1.0;
        let left = low + mid + high + hiss * 0.03;
        let right = low + mid * 0.8 + high + hiss * 0.03;

        samples[index * 2] = left;
        samples[index * 2 + 1] = right;
    }

    samples
}

fn plan(kind: &str, params: serde_json::Value) -> InsertPlan {
    InsertPlan {
        kind: kind.into(),
        params,
    }
}

const BLOCK_FRAMES: usize = 256;
const LOOP_FRAMES: usize = 96_000;

#[cfg(feature = "native-fx")]
fn airwindows_worst_case(factory: &nodaw_dsp::factories::DefaultEffectFactory, input: &[f32]) {
    for algorithm in &fx::airwindows::ALGORITHMS {
        let insert = plan(
            fx::AIRWINDOWS,
            serde_json::json!({ "algorithm": algorithm.name }),
        );

        worst_case(
            factory,
            input,
            &format!("airwindows/{}", algorithm.name),
            insert,
            NS_PER_FRAME_BUDGET,
        );
    }
}

fn worst_case(
    factory: &nodaw_dsp::factories::DefaultEffectFactory,
    input: &[f32],
    name: &str,
    insert: InsertPlan,
    budget_ns: f64,
) {
    let frames = input.len() / 2;
    let mut effect = factory.create(&insert, RATE).expect("effect");
    let mut output = vec![0.0f32; BLOCK_FRAMES * 2];
    let mut worst_block = 0.0f64;
    let mut worst_reset = 0.0f64;
    let started = Instant::now();

    for start in (0..frames).step_by(BLOCK_FRAMES) {
        let count = BLOCK_FRAMES.min(frames - start);
        let block = Instant::now();

        if start > 0 && start % LOOP_FRAMES == 0 {
            effect.reset();
            worst_reset = worst_reset.max(block.elapsed().as_secs_f64());
        }

        effect.render(
            &input[start * 2..(start + count) * 2],
            &mut output[..count * 2],
            count,
            RATE,
        );
        worst_block = worst_block.max(block.elapsed().as_secs_f64());
    }

    let elapsed = started.elapsed().as_secs_f64();
    let ns_per_frame = elapsed * 1.0e9 / frames as f64;
    let block_budget_us = BLOCK_FRAMES as f64 / RATE as f64 * 1.0e6;

    println!(
        "{{\"effect\":\"{name}\",\"nsPerFrame\":{ns_per_frame:.2},\"cpuPercentOfOneCore\":{:.3},\"worstBlockUs\":{:.1},\"worstBlockPercentOfBlock\":{:.1},\"worstResetUs\":{:.1},\"withinBudget\":{}}}",
        ns_per_frame * RATE as f64 / 1.0e7,
        worst_block * 1.0e6,
        worst_block * 1.0e6 / block_budget_us * 100.0,
        worst_reset * 1.0e6,
        ns_per_frame <= budget_ns,
    );
}

fn main() {
    let frames = SECONDS * RATE as usize;
    let input = signal(frames);
    let factory = nodaw_dsp::factories::DefaultEffectFactory;
    let cases = [
        (
            "saturation",
            plan(
                fx::SATURATION,
                fx::params_value(&fx::SaturationParams {
                    drive_db: 12.0,
                    tone: 0.3,
                    mix: 0.8,
                }),
            ),
        ),
        (
            "transient",
            plan(
                fx::TRANSIENT,
                fx::params_value(&fx::TransientParams {
                    attack: 0.6,
                    sustain: 0.3,
                    output_db: 0.0,
                }),
            ),
        ),
        (
            "delay",
            plan(
                fx::DELAY,
                fx::params_value(&fx::DelayFxParams {
                    feedback: 0.45,
                    mix: 0.3,
                    damping: 0.3,
                    ping_pong: true,
                    sync: Some(fx::DelaySync::EighthDotted),
                    bpm: 120.0,
                    ..fx::DelayFxParams::default()
                }),
            ),
        ),
        (
            "chorus",
            plan(
                fx::CHORUS,
                fx::params_value(&fx::ChorusParams {
                    voices: 4,
                    rate_hz: 0.6,
                    depth_ms: 12.0,
                    spread: 0.8,
                    mix: 0.4,
                }),
            ),
        ),
        (
            "compressor-sidechain",
            plan(
                fx::COMPRESSOR,
                fx::params_value(&fx::CompressorParams {
                    threshold_db: -24.0,
                    ratio: 4.0,
                    attack_ms: 5.0,
                    release_ms: 120.0,
                    knee_db: 3.0,
                    makeup_db: 0.0,
                    mix: 1.0,
                    sidechain: Some("kick".into()),
                    metered: None,
                }),
            ),
        ),
        (
            "limiter",
            plan(
                fx::LIMITER,
                fx::params_value(&fx::LimiterParams {
                    ceiling_db: -1.0,
                    release_ms: 120.0,
                    lookahead_ms: 3.0,
                }),
            ),
        ),
    ];

    for (name, insert) in cases {
        let budget = NS_PER_FRAME_BUDGET;
        let mut effect = factory.create(&insert, RATE).expect("effect");
        let mut output = vec![0.0f32; input.len()];

        effect.render(&input, &mut output, frames, RATE);

        let started = Instant::now();

        for _ in 0..REPEATS {
            effect.render(&input, &mut output, frames, RATE);
        }

        let elapsed = started.elapsed().as_secs_f64();
        let ratio = (REPEATS * SECONDS) as f64 / elapsed;
        let ns_per_frame = elapsed * 1.0e9 / (REPEATS * frames) as f64;
        let cpu_percent = ns_per_frame * RATE as f64 / 1.0e7;

        println!(
            "{{\"effect\":\"{name}\",\"realtimeRatio\":{ratio:.0},\"nsPerFrame\":{ns_per_frame:.2},\"cpuPercentOfOneCore\":{cpu_percent:.3},\"withinBudget\":{}}}",
            ns_per_frame <= budget,
        );
    }

    #[cfg(feature = "native-fx")]
    airwindows_worst_case(&factory, &input);

    #[cfg(feature = "native-fx")]
    worst_case(
        &factory,
        &input,
        "granular",
        plan(
            fx::GRANULAR,
            fx::params_value(&fx::GranularParams {
                density: 0.9,
                feedback: 0.5,
                ..fx::GranularParams::default()
            }),
        ),
        NS_PER_FRAME_REVERB_BUDGET,
    );

    for space in fx::ReverbSpace::ALL {
        let params = fx::ReverbParams {
            space,
            room: 0.5,
            mix: 1.0,
            predelay_frames: 960,
            ..fx::ReverbParams::default()
        };

        worst_case(
            &factory,
            &input,
            &format!("reverb/{}", space.name()),
            plan(fx::REVERB, fx::params_value(&params)),
            NS_PER_FRAME_REVERB_BUDGET,
        );
    }

    let fixture = nodaw_dsp::testing::fixture_plan();
    let mut renderer =
        OfflineRenderer::new(&fixture, OfflineRenderOptions::default()).expect("fixture renderer");
    let cancel = AtomicBool::new(false);
    let started = Instant::now();
    let samples = renderer.render(&cancel, &mut |_, _| {}).expect("render");
    let elapsed = started.elapsed().as_secs_f64();
    let seconds = fixture.duration_frames as f64 / RATE as f64;
    let peak = samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    println!(
        "{{\"fixture\":true,\"realtimeRatio\":{:.1},\"frames\":{},\"peak\":{peak:.4}}}",
        seconds / elapsed,
        samples.len() / 2,
    );
}
