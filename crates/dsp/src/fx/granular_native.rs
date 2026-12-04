use std::ptr::NonNull;

use fx_sys::{
    nodaw_clouds_create, nodaw_clouds_destroy, nodaw_clouds_process, nodaw_clouds_reset,
    NodawClouds, NodawCloudsControl,
};

use super::granular::{GranularParams, GRANULAR_BLOCK, GRANULAR_LATENCY_FRAMES};
use crate::dsp::rational::{Decimator3to2, Interpolator2to3};
use crate::traits::Effect;

const BLOCK_32K: usize = GRANULAR_BLOCK * 2 / 3;
const GRANULAR_MODE: i32 = 0;
// Undoes the module's output stage: it halves the level (`SoftConvert`) and its equal-power mix leaves dry 9 dB low.
const MODULE_GAIN: f32 = 2.0 * core::f32::consts::SQRT_2;
const SEED: u32 = 0x007c_10d5;

struct Processor(NonNull<NodawClouds>);

// SAFETY: a processor is used by one thread at a time (the effect that owns it).
unsafe impl Send for Processor {}

impl Drop for Processor {
    fn drop(&mut self) {
        // SAFETY: created by nodaw_clouds_create and dropped once.
        unsafe { nodaw_clouds_destroy(self.0.as_ptr()) };
    }
}

pub struct GranularEffect {
    processor: Processor,
    control: NodawCloudsControl,
    down: [Decimator3to2; 2],
    up: [Interpolator2to3; 2],
    gather: [[f32; GRANULAR_BLOCK]; 2],
    play: [[f32; GRANULAR_BLOCK]; 2],
    position: usize,
}

impl GranularEffect {
    pub fn new(params: &GranularParams) -> Result<Self, String> {
        // SAFETY: plain constructor; null means failure.
        let handle = unsafe { nodaw_clouds_create(GRANULAR_MODE, SEED) };
        let processor = NonNull::new(handle)
            .map(Processor)
            .ok_or_else(|| "the granular processor could not be created".to_owned())?;

        Ok(Self {
            processor,
            control: NodawCloudsControl {
                position: params.position,
                size: params.size,
                pitch: params.pitch,
                density: params.density,
                texture: params.texture,
                dry_wet: params.mix,
                stereo_spread: params.spread,
                feedback: params.feedback,
                reverb: params.reverb,
                freeze: i32::from(params.freeze),
            },
            down: [Decimator3to2::new(), Decimator3to2::new()],
            up: [Interpolator2to3::new(), Interpolator2to3::new()],
            gather: [[0.0; GRANULAR_BLOCK]; 2],
            play: [[0.0; GRANULAR_BLOCK]; 2],
            position: 0,
        })
    }

    fn process_block(&mut self) {
        let mut low_in = [[0.0f32; BLOCK_32K]; 2];
        let mut low_out = [[0.0f32; BLOCK_32K]; 2];

        for ((decimator, gathered), low) in self.down.iter_mut().zip(&self.gather).zip(&mut low_in)
        {
            decimator.process(gathered, low);
        }

        let [in_left, in_right] = &low_in;
        let [out_left, out_right] = &mut low_out;

        // SAFETY: the handle is live; every buffer holds BLOCK_32K frames and none alias.
        unsafe {
            nodaw_clouds_process(
                self.processor.0.as_ptr(),
                &self.control,
                in_left.as_ptr(),
                in_right.as_ptr(),
                out_left.as_mut_ptr(),
                out_right.as_mut_ptr(),
                BLOCK_32K as i32,
            )
        };

        for ((interpolator, low), played) in self.up.iter_mut().zip(&low_out).zip(&mut self.play) {
            interpolator.process(low, played);
        }
    }
}

impl Effect for GranularEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for frame in 0..frames {
            output[frame * 2] = self.play[0][self.position] * MODULE_GAIN;
            output[frame * 2 + 1] = self.play[1][self.position] * MODULE_GAIN;
            self.gather[0][self.position] = input[frame * 2];
            self.gather[1][self.position] = input[frame * 2 + 1];
            self.position += 1;

            if self.position == GRANULAR_BLOCK {
                self.process_block();
                self.position = 0;
            }
        }
    }

    fn reset(&mut self) {
        // SAFETY: the handle is live; reset does not allocate.
        unsafe { nodaw_clouds_reset(self.processor.0.as_ptr()) };

        for (decimator, interpolator) in self.down.iter_mut().zip(&mut self.up) {
            decimator.reset();
            interpolator.reset();
        }

        self.gather = [[0.0; GRANULAR_BLOCK]; 2];
        self.play = [[0.0; GRANULAR_BLOCK]; 2];
        self.position = 0;
    }

    fn latency_frames(&self) -> u32 {
        GRANULAR_LATENCY_FRAMES
    }
}
