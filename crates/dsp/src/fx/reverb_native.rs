use std::ptr::NonNull;

use fx_sys as sys;

use crate::fx::reverb_spaces::{cloud::COUNT, CloudSpace};
use crate::traits::Effect;

// Fixed frames per CloudSeed call (its modulation updates per call), keeping renders block-size independent; also its latency.
pub(crate) const GRID_FRAMES: usize = 64;

pub(crate) fn cloud(
    space: &CloudSpace,
    room: f32,
    sample_rate: f32,
) -> Result<Box<dyn Effect>, String> {
    CloudEngine::new(&space.params(room), sample_rate)
        .map(|engine| Box::new(engine) as Box<dyn Effect>)
}

pub(crate) struct CloudEngine {
    handle: NonNull<sys::NodawCs>,
    position: usize,
    in_left: [f32; GRID_FRAMES],
    in_right: [f32; GRID_FRAMES],
    out_left: [f32; GRID_FRAMES],
    out_right: [f32; GRID_FRAMES],
}

// The handle is owned exclusively by this engine and only used through `&mut self`.
unsafe impl Send for CloudEngine {}

impl CloudEngine {
    pub(crate) fn new(params: &[f64; COUNT], sample_rate: f32) -> Result<Self, String> {
        // The vendored delay buffers are sized for 48 kHz.
        if sample_rate != crate::plan::INTERNAL_SAMPLE_RATE as f32 {
            return Err(format!(
                "cloudseed runs at {} Hz only, not {sample_rate}",
                crate::plan::INTERNAL_SAMPLE_RATE
            ));
        }

        let expected = unsafe { sys::nodaw_cs_param_count() } as usize;

        if expected != COUNT {
            return Err(format!(
                "cloudseed expects {expected} parameters, the space table has {COUNT}"
            ));
        }

        let raw = unsafe { sys::nodaw_cs_create(sample_rate, params.as_ptr(), COUNT as i32) };
        let handle = NonNull::new(raw).ok_or("cloudseed could not be created")?;

        Ok(Self {
            handle,
            position: 0,
            in_left: [0.0; GRID_FRAMES],
            in_right: [0.0; GRID_FRAMES],
            out_left: [0.0; GRID_FRAMES],
            out_right: [0.0; GRID_FRAMES],
        })
    }

    fn process_grid(&mut self) {
        unsafe {
            sys::nodaw_cs_process(
                self.handle.as_ptr(),
                self.in_left.as_ptr(),
                self.in_right.as_ptr(),
                self.out_left.as_mut_ptr(),
                self.out_right.as_mut_ptr(),
                GRID_FRAMES as i32,
            );
        }
    }
}

impl Effect for CloudEngine {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for frame in 0..frames {
            output[frame * 2] = self.out_left[self.position];
            output[frame * 2 + 1] = self.out_right[self.position];
            self.in_left[self.position] = input[frame * 2];
            self.in_right[self.position] = input[frame * 2 + 1];
            self.position += 1;

            if self.position == GRID_FRAMES {
                self.process_grid();
                self.position = 0;
            }
        }
    }

    fn reset(&mut self) {
        unsafe { sys::nodaw_cs_reset(self.handle.as_ptr()) };

        self.position = 0;
        self.in_left = [0.0; GRID_FRAMES];
        self.in_right = [0.0; GRID_FRAMES];
        self.out_left = [0.0; GRID_FRAMES];
        self.out_right = [0.0; GRID_FRAMES];
    }

    fn latency_frames(&self) -> u32 {
        GRID_FRAMES as u32
    }
}

impl Drop for CloudEngine {
    fn drop(&mut self) {
        unsafe { sys::nodaw_cs_destroy(self.handle.as_ptr()) };
    }
}
