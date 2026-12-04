#![cfg(feature = "native-fx")]

use std::ffi::{CStr, CString};

use assert_no_alloc::AllocDisabler;
use nodaw_dsp::fx::airwindows::{param_key, ALGORITHMS};
use nodaw_dsp::fx::{StarterEffectFactory, AIRWINDOWS};
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::traits::{Effect, EffectFactory};

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

const RATE: f32 = 48_000.0;
const FRAMES: usize = 48_000;

fn effect(algorithm: &str, values: serde_json::Value) -> Box<dyn Effect> {
    let plan = InsertPlan {
        kind: AIRWINDOWS.into(),
        params: serde_json::json!({ "algorithm": algorithm, "values": values }),
    };

    StarterEffectFactory
        .create(&plan, RATE)
        .expect("curated algorithm")
}

fn signal() -> Vec<f32> {
    let mut samples = vec![0.0f32; FRAMES * 2];

    samples[0] = 1.0;
    samples[1] = 1.0;

    for frame in 4_800..FRAMES {
        let value = 0.25 * libm::sinf(frame as f32 / RATE * 220.0 * core::f32::consts::TAU);

        samples[frame * 2] = value;
        samples[frame * 2 + 1] = value * 0.8;
    }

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

#[test]
fn every_curated_algorithm_has_the_promised_parameters() {
    for algorithm in &ALGORITHMS {
        let name = CString::new(algorithm.name).expect("name");
        let handle = unsafe { fx_sys::nodaw_aw_create(name.as_ptr(), RATE) };

        assert!(
            !handle.is_null(),
            "{} is not in the shim registry",
            algorithm.name
        );

        let count = unsafe { fx_sys::nodaw_aw_param_count(handle) } as usize;
        let keys: Vec<String> = (0..count)
            .map(|index| {
                let mut buffer = [0 as std::ffi::c_char; 40];

                unsafe {
                    fx_sys::nodaw_aw_param_name(
                        handle,
                        index as i32,
                        buffer.as_mut_ptr(),
                        buffer.len() as i32,
                    )
                };

                param_key(&unsafe { CStr::from_ptr(buffer.as_ptr()) }.to_string_lossy())
            })
            .collect();

        unsafe { fx_sys::nodaw_aw_destroy(handle) };
        assert_eq!(keys, algorithm.params, "{} parameter keys", algorithm.name);
    }
}

#[test]
fn curated_algorithms_are_finite_deterministic_and_block_size_invariant() {
    let input = signal();

    for algorithm in &ALGORITHMS {
        let reference = render(
            effect(algorithm.name, serde_json::json!({})).as_mut(),
            &input,
            256,
        );
        let again = render(
            effect(algorithm.name, serde_json::json!({})).as_mut(),
            &input,
            256,
        );
        let energy: f32 = reference.iter().map(|sample| sample * sample).sum();

        assert!(
            reference.iter().all(|sample| sample.is_finite()),
            "{} is not finite",
            algorithm.name
        );
        assert!(energy > 1.0, "{} is silent ({energy})", algorithm.name);
        assert!(
            reference == again,
            "{} differs between two instances",
            algorithm.name
        );

        for block in [1, 64, 1_000] {
            let split = render(
                effect(algorithm.name, serde_json::json!({})).as_mut(),
                &input,
                block,
            );

            assert!(
                reference == split,
                "{} changes with {block}-frame blocks",
                algorithm.name
            );
        }
    }
}

#[test]
fn reset_restores_the_fresh_state_in_place_without_allocating() {
    let input = signal();

    for algorithm in &ALGORITHMS {
        let values = serde_json::json!({ algorithm.params[0]: 0.8 });
        let fresh = render(effect(algorithm.name, values.clone()).as_mut(), &input, 256);
        let mut used = effect(algorithm.name, values);
        let mut scratch = vec![0.0f32; input.len()];
        let before = unsafe { fx_sys::nodaw_fx_guarded_allocations() };

        assert_no_alloc::assert_no_alloc(|| {
            used.render(&input, &mut scratch, FRAMES, RATE);
            used.reset();
        });

        let after_reset = render(used.as_mut(), &input, 256);

        assert_eq!(
            unsafe { fx_sys::nodaw_fx_guarded_allocations() },
            before,
            "{} allocated in C++",
            algorithm.name
        );
        assert!(
            fresh == after_reset,
            "{} keeps state after reset",
            algorithm.name
        );
    }
}

#[test]
fn the_cpp_allocation_guard_sees_operator_new() {
    let before = unsafe { fx_sys::nodaw_fx_guarded_allocations() };

    unsafe { fx_sys::nodaw_fx_guard_probe() };

    assert_eq!(
        unsafe { fx_sys::nodaw_fx_guarded_allocations() },
        before + 2,
        "one new and one delete"
    );
}

#[test]
fn the_factory_rejects_uncurated_algorithms_unknown_keys_and_out_of_range_values() {
    let create = |params: serde_json::Value| {
        StarterEffectFactory
            .create(
                &InsertPlan {
                    kind: AIRWINDOWS.into(),
                    params,
                },
                RATE,
            )
            .err()
            .unwrap_or_default()
    };

    assert!(create(serde_json::json!({ "algorithm": "Chamber2" })).contains("not curated"));
    assert!(
        create(serde_json::json!({ "algorithm": "Tube2", "values": { "drive": 0.5 } }))
            .contains("has no `drive`")
    );
    assert!(
        create(serde_json::json!({ "algorithm": "Tube2", "values": { "tube": 1.5 } }))
            .contains("within 0..1")
    );
    assert!(create(serde_json::json!({ "algorithm": "Tube2", "mix": -0.1 })).contains("mix"));
}

#[test]
fn mix_zero_passes_the_input_through() {
    let input = signal();
    let plan = InsertPlan {
        kind: AIRWINDOWS.into(),
        params: serde_json::json!({ "algorithm": "FireAmp", "mix": 0.0 }),
    };
    let output = render(
        StarterEffectFactory
            .create(&plan, RATE)
            .expect("effect")
            .as_mut(),
        &input,
        256,
    );

    assert!(output == input);
}
