use assert_no_alloc::AllocDisabler;
use nodaw_dsp::fx::{ReverbParams, ReverbSpace, StarterEffectFactory, REVERB};
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::testing::parallel_map;
use nodaw_dsp::traits::{Effect, EffectFactory};

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

const RATE: f32 = 48_000.0;

fn reverb(space: ReverbSpace, room: f32) -> Box<dyn Effect> {
    let params = ReverbParams {
        space,
        room,
        mix: 1.0,
        predelay_frames: 0,
        ..ReverbParams::default()
    };
    let plan = InsertPlan {
        kind: REVERB.into(),
        params: serde_json::to_value(params).expect("params"),
    };

    StarterEffectFactory.create(&plan, RATE).expect("space")
}

fn impulse(frames: usize) -> Vec<f32> {
    let mut samples = vec![0.0f32; frames * 2];

    samples[0] = 1.0;
    samples[1] = 1.0;

    samples
}

fn render(effect: &mut dyn Effect, input: &[f32], block: usize) -> Vec<f32> {
    let mut output = vec![0.0f32; input.len()];
    let frames = input.len() / 2;
    let mut start = 0;

    while start < frames {
        let count = block.min(frames - start);

        effect.render(
            &input[start * 2..(start + count) * 2],
            &mut output[start * 2..(start + count) * 2],
            count,
            RATE,
        );
        start += count;
    }

    output
}

fn rt60(output: &[f32]) -> f32 {
    let energy: Vec<f64> = output
        .chunks(2)
        .map(|frame| ((frame[0] + frame[1]) as f64).powi(2))
        .collect();
    let mut remaining = energy.iter().sum::<f64>();
    let total = remaining.max(1.0e-30);
    let mut start = None;
    let mut end = None;

    for (frame, value) in energy.iter().enumerate() {
        let level = 10.0 * (remaining / total).max(1.0e-30).log10();

        if start.is_none() && level <= -5.0 {
            start = Some(frame);
        }

        if end.is_none() && level <= -35.0 {
            end = Some(frame);
            break;
        }

        remaining -= value;
    }

    match (start, end) {
        (Some(start), Some(end)) if end > start => 60.0 / (30.0 / ((end - start) as f32 / RATE)),
        _ => f32::INFINITY,
    }
}

#[test]
fn every_space_decays_within_its_designed_rt60() {
    let mut problems = Vec::new();
    let renders: Vec<(ReverbSpace, f32)> = ReverbSpace::ALL
        .iter()
        .flat_map(|space| [0.0, 0.5, 1.0].map(|room| (*space, room)))
        .collect();
    let decays = parallel_map(&renders, |(space, room)| {
        let frames = ((space.design().rt60.1 * 3.0 + 2.0) * RATE) as usize;

        rt60(&render(
            reverb(*space, *room).as_mut(),
            &impulse(frames),
            256,
        ))
    });

    for (space, measured) in ReverbSpace::ALL.iter().zip(decays.chunks(3)) {
        let design = space.design();

        eprintln!(
            "[reverb] {:<16} rt60 room 0 {:.2} s, 0.5 {:.2} s, 1 {:.2} s (design {:.1}..{:.1})",
            space.name(),
            measured[0],
            measured[1],
            measured[2],
            design.rt60.0,
            design.rt60.1
        );

        if measured[1] < design.rt60.0 || measured[1] > design.rt60.1 {
            problems.push(format!(
                "{}: RT60 {:.2} s at room 0.5 is outside {:?}",
                space.name(),
                measured[1],
                design.rt60
            ));
        }

        if !(measured[0] < measured[1] && measured[1] < measured[2]) {
            problems.push(format!(
                "{}: room does not lengthen the decay ({measured:?})",
                space.name()
            ));
        }
    }

    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

fn energy(output: &[f32]) -> f64 {
    output
        .iter()
        .map(|sample| (*sample as f64) * (*sample as f64))
        .sum()
}

#[test]
fn every_space_sends_with_the_energy_of_the_fdn() {
    let frames = 48_000 * 20;
    let reference = energy(&render(
        reverb(ReverbSpace::Fdn, 0.5).as_mut(),
        &impulse(frames),
        256,
    ));
    let energies = parallel_map(&ReverbSpace::ALL, |space| {
        energy(&render(reverb(*space, 0.5).as_mut(), &impulse(frames), 256))
    });

    for (space, wet) in ReverbSpace::ALL.iter().zip(energies) {
        let difference = 10.0 * (wet / reference).log10();

        assert!(
            difference.abs() < 1.0,
            "{}: wet energy {difference:+.2} dB against the FDN",
            space.name()
        );
    }
}

fn burst() -> Vec<f32> {
    let mut samples = vec![0.0f32; 48_000 * 4 * 2];

    for frame in 0..48_000 {
        let value = 0.3 * libm::sinf(frame as f32 / RATE * 220.0 * core::f32::consts::TAU);

        samples[frame * 2] = value;
        samples[frame * 2 + 1] = value;
    }

    samples
}

#[test]
fn spaces_are_finite_dc_free_deterministic_and_block_size_invariant() {
    let input = burst();

    parallel_map(&ReverbSpace::ALL, |space| {
        let space = *space;
        let reference = render(reverb(space, 0.5).as_mut(), &input, 256);
        let mean =
            reference.iter().map(|sample| *sample as f64).sum::<f64>() / reference.len() as f64;
        let rms = (energy(&reference) / reference.len() as f64).sqrt();

        assert!(
            reference.iter().all(|sample| sample.is_finite()),
            "{} is not finite",
            space.name()
        );
        assert!(
            mean.abs() < rms * 0.01,
            "{}: DC {mean:e} against RMS {rms:e}",
            space.name()
        );
        assert!(
            reference == render(reverb(space, 0.5).as_mut(), &input, 256),
            "{} differs between instances",
            space.name()
        );

        for block in [1, 64, 1_000] {
            assert!(
                reference == render(reverb(space, 0.5).as_mut(), &input, block),
                "{} changes with {block}-frame blocks",
                space.name()
            );
        }
    });
}

#[test]
fn reset_returns_to_the_fresh_state_without_allocating() {
    let input = burst();

    for space in ReverbSpace::ALL {
        let fresh = render(reverb(space, 0.5).as_mut(), &input, 256);
        let mut used = reverb(space, 0.5);
        let mut scratch = vec![0.0f32; input.len()];
        let before = unsafe { fx_sys::nodaw_fx_guarded_allocations() };
        let started = std::time::Instant::now();

        assert_no_alloc::assert_no_alloc(|| {
            used.render(&input, &mut scratch, input.len() / 2, RATE);
            used.reset();
        });

        let elapsed = started.elapsed();

        eprintln!(
            "[reverb] {:<16} render 4 s + reset in {elapsed:?}",
            space.name()
        );
        assert_eq!(
            unsafe { fx_sys::nodaw_fx_guarded_allocations() },
            before,
            "{} allocated in C++",
            space.name()
        );
        assert!(
            fresh == render(used.as_mut(), &input, 256),
            "{} keeps state after reset",
            space.name()
        );
    }
}
