use fx_sys::NodawStretch;

pub const WARP_VERSION: u32 = 1;
const CHUNK: usize = 512;
const MAX_RATE: f64 = 16.0;
const MAX_FRAMES: f64 = 48_000.0 * 1_800.0;
const SEED: u64 = 0x006e_6f64_6177;

pub struct Warp<'a> {
    pub left: &'a [f32],
    pub right: &'a [f32],
    pub source: &'a [f64],
    pub target: &'a [f64],
    pub semitones: f32,
    pub keep_formants: bool,
}

pub fn warp(input: &Warp, cancelled: &dyn Fn() -> bool) -> Result<[Vec<f32>; 2], String> {
    let map = Map::new(input.source, input.target)?;
    let start = input.source[0].round() as i64;
    let mut frames = input.target[input.target.len() - 1].round().max(0.0) as usize;

    if input.left.len() != input.right.len() {
        return Err("the warp needs two channels of equal length".into());
    }

    if map.is_identity() {
        frames = frames.min(usize::try_from(input.left.len() as i64 - start).unwrap_or(0));

        if frames == 0 {
            return Err("the clip starts where the source ends".into());
        }
    }

    if map.is_identity() && input.semitones == 0.0 {
        return Ok([
            copy(input.left, start, frames),
            copy(input.right, start, frames),
        ]);
    }

    let stretch = Stretcher::new(input.semitones, input.keep_formants)?;
    let (input_latency, output_latency) = stretch.latency();
    let ahead =
        |output: f64| f64::from(input_latency) + map.rate(output) * f64::from(output_latency);
    let mut fed = map.source(0.0).round() as i64;
    let seek = ahead(0.0).round() as usize;
    let mut scratch = [vec![0.0; seek], vec![0.0; seek]];

    read(input, fed, &mut scratch);
    stretch.output_seek(&scratch[0], &scratch[1])?;
    fed += seek as i64;

    let mut out = [vec![0.0; frames], vec![0.0; frames]];
    let mut produced = 0;

    while produced < frames {
        if cancelled() {
            return Err("cancelled".into());
        }

        let count = CHUNK.min(frames - produced);
        let end = (produced + count) as f64;
        let wanted = (map.source(end) + ahead(end)).round() as i64;
        let consumed = usize::try_from(wanted - fed).unwrap_or(0);

        scratch[0].resize(consumed, 0.0);
        scratch[1].resize(consumed, 0.0);
        read(input, fed, &mut scratch);

        let [left, right] = &mut out;

        stretch.process(
            &scratch[0],
            &scratch[1],
            &mut left[produced..produced + count],
            &mut right[produced..produced + count],
        )?;
        fed += consumed as i64;
        produced += count;
    }

    Ok(out)
}

fn copy(channel: &[f32], start: i64, frames: usize) -> Vec<f32> {
    (0..frames as i64)
        .map(|index| sample(channel, start + index))
        .collect()
}

fn sample(channel: &[f32], index: i64) -> f32 {
    usize::try_from(index)
        .ok()
        .and_then(|index| channel.get(index))
        .copied()
        .unwrap_or(0.0)
}

fn read(input: &Warp, start: i64, scratch: &mut [Vec<f32>; 2]) {
    for (channel, buffer) in [input.left, input.right]
        .into_iter()
        .zip(scratch.iter_mut())
    {
        for (offset, slot) in buffer.iter_mut().enumerate() {
            *slot = sample(channel, start + offset as i64);
        }
    }
}

struct Map<'a> {
    source: &'a [f64],
    target: &'a [f64],
}

impl<'a> Map<'a> {
    fn new(source: &'a [f64], target: &'a [f64]) -> Result<Self, String> {
        let ascending = |points: &[f64]| {
            points.iter().all(|point| point.is_finite())
                && points.windows(2).all(|pair| pair[1] > pair[0])
        };

        if source.len() < 2 || source.len() != target.len() {
            return Err("the warp needs the same two or more beats in both grids".into());
        }

        if !ascending(source) || !ascending(target) || target[0] != 0.0 {
            return Err("the warp's beats must ascend and the target must start at 0".into());
        }

        let steep = source
            .windows(2)
            .zip(target.windows(2))
            .any(|(source, target)| {
                let rate = (source[1] - source[0]) / (target[1] - target[0]);

                !(1.0 / MAX_RATE..=MAX_RATE).contains(&rate)
            });

        if steep || target[target.len() - 1] > MAX_FRAMES || source[0].abs() > MAX_FRAMES {
            return Err(format!("the warp stretches each beat at most {MAX_RATE}× either way, over at most 30 minutes"));
        }

        Ok(Self { source, target })
    }

    fn segment(&self, output: f64) -> usize {
        let last = self.target.len() - 2;

        self.target[1..=last]
            .iter()
            .position(|&boundary| output < boundary)
            .unwrap_or(last)
    }

    fn rate(&self, output: f64) -> f64 {
        let at = self.segment(output);

        (self.source[at + 1] - self.source[at]) / (self.target[at + 1] - self.target[at])
    }

    fn source(&self, output: f64) -> f64 {
        let at = self.segment(output);

        self.source[at] + (output - self.target[at]) * self.rate(output)
    }

    fn is_identity(&self) -> bool {
        self.source
            .iter()
            .zip(self.target)
            .all(|(source, target)| (source - self.source[0] - target).abs() < 0.5)
    }
}

struct Stretcher {
    handle: *mut NodawStretch,
}

impl Stretcher {
    fn new(semitones: f32, keep_formants: bool) -> Result<Self, String> {
        // SAFETY: the shim returns an owned handle or null.
        let handle = unsafe { fx_sys::nodaw_stretch_new(48_000.0, SEED) };

        if handle.is_null() {
            return Err("the time-stretcher could not start".into());
        }

        // SAFETY: a live handle from `nodaw_stretch_new`.
        unsafe { fx_sys::nodaw_stretch_set_transpose(handle, semitones, i32::from(keep_formants)) };

        Ok(Self { handle })
    }

    fn latency(&self) -> (i32, i32) {
        // SAFETY: a live handle.
        unsafe {
            (
                fx_sys::nodaw_stretch_input_latency(self.handle),
                fx_sys::nodaw_stretch_output_latency(self.handle),
            )
        }
    }

    fn output_seek(&self, left: &[f32], right: &[f32]) -> Result<(), String> {
        // SAFETY: a live handle; both buffers hold `left.len()` samples.
        let ok = unsafe {
            fx_sys::nodaw_stretch_output_seek(
                self.handle,
                left.as_ptr(),
                right.as_ptr(),
                left.len() as i32,
            )
        };

        (ok != 0)
            .then_some(())
            .ok_or_else(|| "the time-stretcher failed".into())
    }

    fn process(
        &self,
        in_left: &[f32],
        in_right: &[f32],
        out_left: &mut [f32],
        out_right: &mut [f32],
    ) -> Result<(), String> {
        // SAFETY: a live handle; the input buffers hold `in_left.len()`
        // samples and the output buffers `out_left.len()`, not aliased.
        let ok = unsafe {
            fx_sys::nodaw_stretch_process(
                self.handle,
                in_left.as_ptr(),
                in_right.as_ptr(),
                in_left.len() as i32,
                out_left.as_mut_ptr(),
                out_right.as_mut_ptr(),
                out_left.len() as i32,
            )
        };

        (ok != 0)
            .then_some(())
            .ok_or_else(|| "the time-stretcher failed".into())
    }
}

impl Drop for Stretcher {
    fn drop(&mut self) {
        // SAFETY: the handle came from `nodaw_stretch_new` and is freed once.
        unsafe { fx_sys::nodaw_stretch_free(self.handle) };
    }
}
