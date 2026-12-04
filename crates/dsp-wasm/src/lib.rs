use std::alloc::{alloc, dealloc, Layout};
use std::cell::RefCell;

use nodaw_dsp::amp::AmpLibrary;
use nodaw_dsp::engine::{inserts, Engine, OutputMode};
use nodaw_dsp::fx::CabLibrary;
use nodaw_dsp::plan::{PlanDiff, RenderPlan};
use nodaw_dsp::sampler::library::PackFileLibrary;
use nodaw_dsp::soundfont::SoundFontLibrary;
use nodaw_dsp::testing::fixture_checksum;
use nodaw_dsp::traits::EngineFactories;

thread_local! {
    static ENGINE: RefCell<Option<Engine>> = const { RefCell::new(None) };
    static PLAN: RefCell<Option<RenderPlan>> = const { RefCell::new(None) };
    static LAST_ERROR: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn set_error(message: impl Into<String>) {
    LAST_ERROR.with(|slot| *slot.borrow_mut() = message.into().into_bytes());
}

#[no_mangle]
pub extern "C" fn plan_version() -> u32 {
    nodaw_dsp::PLAN_VERSION
}

#[no_mangle]
pub extern "C" fn render_checksum(block: u32, frames: u32) -> u64 {
    fixture_checksum(block.max(1) as usize, frames.max(1) as usize)
}

#[no_mangle]
pub extern "C" fn engine_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }

    let layout = Layout::from_size_align(len, 1).expect("valid allocation layout");

    // SAFETY: the layout has a non-zero size, so `alloc` returns a valid
    // pointer or null.
    unsafe { alloc(layout) }
}

/// # Safety
/// `pointer`/`len` must come from a single `engine_alloc` call.
#[no_mangle]
pub unsafe extern "C" fn engine_free(pointer: *mut u8, len: usize) {
    if pointer.is_null() || len == 0 {
        return;
    }

    let layout = Layout::from_size_align(len, 1).expect("valid allocation layout");

    dealloc(pointer, layout);
}

/// # Safety
/// `path`/`path_len` and `data`/`data_len` must describe readable buffers.
#[no_mangle]
pub unsafe extern "C" fn engine_register_soundfont(
    path: *const u8,
    path_len: usize,
    data: *const u8,
    data_len: usize,
) -> i32 {
    let Ok(path) = std::str::from_utf8(std::slice::from_raw_parts(path, path_len)) else {
        set_error("SoundFont path is not UTF-8");

        return -1;
    };

    match SoundFontLibrary::register(path, std::slice::from_raw_parts(data, data_len)) {
        Ok(()) => 0,
        Err(error) => {
            set_error(error);

            -2
        }
    }
}

/// # Safety
/// `path`/`path_len` and `data`/`data_len` must describe readable buffers.
#[no_mangle]
pub unsafe extern "C" fn engine_register_pack_file(
    path: *const u8,
    path_len: usize,
    data: *const u8,
    data_len: usize,
) -> i32 {
    let Ok(path) = std::str::from_utf8(std::slice::from_raw_parts(path, path_len)) else {
        set_error("pack file path is not UTF-8");

        return -1;
    };

    match PackFileLibrary::register(path, std::slice::from_raw_parts(data, data_len)) {
        Ok(()) => 0,
        Err(error) => {
            set_error(error);

            -2
        }
    }
}

/// # Safety
/// `path`/`path_len` and `data`/`data_len` must describe readable buffers.
#[no_mangle]
pub unsafe extern "C" fn engine_register_amp(
    path: *const u8,
    path_len: usize,
    data: *const u8,
    data_len: usize,
) -> i32 {
    let Ok(path) = std::str::from_utf8(std::slice::from_raw_parts(path, path_len)) else {
        set_error("amp capture path is not UTF-8");

        return -1;
    };

    match AmpLibrary::register(path, std::slice::from_raw_parts(data, data_len)) {
        Ok(_) => 0,
        Err(error) => {
            set_error(error);

            -2
        }
    }
}

/// # Safety
/// `path`/`path_len` and `data`/`data_len` must describe readable buffers.
#[no_mangle]
pub unsafe extern "C" fn engine_register_cab(
    path: *const u8,
    path_len: usize,
    data: *const u8,
    data_len: usize,
    trim: u32,
) -> i32 {
    let Ok(path) = std::str::from_utf8(std::slice::from_raw_parts(path, path_len)) else {
        set_error("cabinet IR path is not UTF-8");

        return -1;
    };

    match CabLibrary::register(path, std::slice::from_raw_parts(data, data_len), trim != 0) {
        Ok(_) => 0,
        Err(error) => {
            set_error(error);

            -2
        }
    }
}

/// # Safety
/// `pointer`/`len` must describe a readable buffer.
#[no_mangle]
pub unsafe extern "C" fn engine_load_plan(pointer: *const u8, len: usize) -> i32 {
    let bytes = std::slice::from_raw_parts(pointer, len);
    let plan: RenderPlan = match serde_json::from_slice(bytes) {
        Ok(plan) => plan,
        Err(error) => {
            set_error(format!("invalid RenderPlan JSON: {error}"));

            return -1;
        }
    };

    match Engine::new(&plan, OutputMode::Export) {
        Ok(engine) => {
            ENGINE.with(|slot| *slot.borrow_mut() = Some(engine));
            PLAN.with(|slot| *slot.borrow_mut() = Some(plan));

            0
        }
        Err(error) => {
            set_error(format!("cannot build engine: {error}"));

            -2
        }
    }
}

/// # Safety
/// `pointer`/`len` must describe a readable buffer.
#[no_mangle]
pub unsafe extern "C" fn engine_apply_diff(pointer: *const u8, len: usize) -> i32 {
    let bytes = std::slice::from_raw_parts(pointer, len);
    let diff: PlanDiff = match serde_json::from_slice(bytes) {
        Ok(diff) => diff,
        Err(error) => {
            set_error(format!("invalid PlanDiff JSON: {error}"));

            return -1;
        }
    };

    ENGINE.with(|slot| {
        let mut borrow = slot.borrow_mut();
        let Some(engine) = borrow.as_mut() else {
            set_error("no engine loaded");

            return -3;
        };

        match diff {
            PlanDiff::ReplacePlan { plan } => {
                match Engine::prepare_with(&plan, EngineFactories::default()) {
                    Ok(prepared) => {
                        let at_frame = engine.frame();
                        drop(engine.swap(prepared, at_frame));
                        PLAN.with(|slot| *slot.borrow_mut() = Some(*plan));

                        0
                    }
                    Err(error) => {
                        set_error(format!("cannot prepare plan: {error}"));

                        -2
                    }
                }
            }
            PlanDiff::SetInsertParams { updates } => PLAN.with(|slot| {
                let mut plan = slot.borrow_mut();
                let Some(plan) = plan.as_mut() else {
                    set_error("no plan loaded");

                    return -3;
                };

                match inserts::apply_to_engine(engine, plan, &updates, EngineFactories::default()) {
                    Ok(()) => 0,
                    Err(error) => {
                        set_error(format!("cannot apply insert parameters: {error}"));

                        -2
                    }
                }
            }),
            other => match engine.apply_diff(&other) {
                Ok(reclaimed) => {
                    drop(reclaimed);
                    PLAN.with(|slot| {
                        if let Some(plan) = slot.borrow_mut().as_mut() {
                            plan.apply(&other);
                        }
                    });

                    0
                }
                Err(error) => {
                    set_error(format!("cannot apply diff: {error}"));

                    -2
                }
            },
        }
    })
}

/// # Safety
/// `out` must point to space for `frames * 2` `f32` values.
#[no_mangle]
pub unsafe extern "C" fn engine_render(out: *mut f32, frames: usize) -> i32 {
    ENGINE.with(|slot| {
        let mut borrow = slot.borrow_mut();
        let Some(engine) = borrow.as_mut() else {
            set_error("no engine loaded");

            return -3;
        };

        let slice = std::slice::from_raw_parts_mut(out, frames * 2);
        engine.process(slice);

        if let Some(retired) = engine.take_retired() {
            drop(retired);
        }

        0
    })
}

// Frames arrive split into two u32 halves to avoid BigInt marshalling.
#[no_mangle]
pub extern "C" fn engine_seek(frame_lo: u32, frame_hi: u32) {
    let frame = ((frame_hi as u64) << 32) | frame_lo as u64;

    ENGINE.with(|slot| {
        if let Some(engine) = slot.borrow_mut().as_mut() {
            engine.seek(frame);
        }
    });
}

#[no_mangle]
pub extern "C" fn engine_frame_lo() -> u32 {
    ENGINE.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|engine| engine.frame() as u32)
            .unwrap_or(0)
    })
}

#[no_mangle]
pub extern "C" fn engine_frame_hi() -> u32 {
    ENGINE.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|engine| (engine.frame() >> 32) as u32)
            .unwrap_or(0)
    })
}

#[no_mangle]
pub extern "C" fn engine_meters_ptr() -> *const f32 {
    ENGINE.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|engine| engine.meters().as_ptr())
            .unwrap_or(std::ptr::null())
    })
}

#[no_mangle]
pub extern "C" fn engine_meters_len() -> usize {
    ENGINE.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|engine| engine.meters().len())
            .unwrap_or(0)
    })
}

#[no_mangle]
pub extern "C" fn engine_last_error_ptr() -> *const u8 {
    LAST_ERROR.with(|slot| slot.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn engine_last_error_len() -> usize {
    LAST_ERROR.with(|slot| slot.borrow().len())
}
