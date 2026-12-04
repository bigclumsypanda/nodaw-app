mod mapped;
mod store;

#[cfg(test)]
mod tests;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, TryLockError};
use std::time::{Duration, Instant};

use nodaw_dsp::engine::{chase_events, pan_gains, Engine, OutputMode, StemSink};
use nodaw_dsp::plan::{validate_plan, RenderPlan};
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};

pub use mapped::StreamedStem;
pub use store::BounceStore;

use crate::background::Priority;
use crate::plugin_host::{StemWriter, MAX_STEM_FRAMES};

pub const PRE_ROLL_FRAMES: u64 = 96_000;
const MAX_PRE_ROLL_FRAMES: u64 = 48_000 * 10;
pub const JOIN_FRAMES: u64 = 1_024;
const MAX_TAIL_FRAMES: u64 = 48_000 * 10;
const SILENT_PEAK: f32 = 1.0e-5;
const SILENT_HOLD_FRAMES: u64 = 12_000;
const BLOCK_FRAMES: usize = 4_096;
const PREPARATION_POLL: Duration = Duration::from_millis(20);
pub const MAX_REGIONS: usize = 256;
pub const DISK_RESERVE_MIN_BYTES: u64 = 2 << 30;
pub const DISK_RESERVE_MAX_BYTES: u64 = 20 << 30;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BounceRegion {
    pub key: String,
    pub from_frame: u64,
    pub to_frame: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BounceRequest {
    pub key: String,
    pub plan: RenderPlan,
    pub regions: Vec<BounceRegion>,
    #[serde(default = "default_pre_roll")]
    pub pre_roll_frames: u64,
}

fn default_pre_roll() -> u64 {
    PRE_ROLL_FRAMES
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bounced {
    pub path: String,
    pub frames: u64,
    pub rendered: usize,
    pub reused: usize,
    pub elapsed_ms: u64,
}

#[cfg(test)]
pub fn bounce(
    request: &BounceRequest,
    factories: EngineFactories,
    store: &BounceStore,
    cancel: &AtomicBool,
) -> Result<Bounced, String> {
    bounce_at(request, factories, store, cancel, Priority::Low)
}

pub fn bounce_at(
    request: &BounceRequest,
    factories: EngineFactories,
    store: &BounceStore,
    cancel: &AtomicBool,
    priority: Priority,
) -> Result<Bounced, String> {
    let started = Instant::now();

    check(request)?;

    let preparation = store.preparation(&request.key);
    let _alone = alone(&preparation, cancel)?;
    let _in_use = store.use_keys(
        std::iter::once(request.key.clone())
            .chain(request.regions.iter().map(|region| region.key.clone()))
            .collect(),
    );
    let path = store.path_of(&request.key);

    if let Some(frames) = store.stems.verify(&request.key) {
        store.stems.touch(&request.key);

        return Ok(Bounced {
            path,
            frames,
            rendered: 0,
            reused: request.regions.len(),
            elapsed_ms: started.elapsed().as_millis() as u64,
        });
    }

    let missing: Vec<usize> = (0..request.regions.len())
        .filter(|index| store.regions.verify(&request.regions[*index].key).is_none())
        .collect();

    let rendered = if missing.is_empty() {
        0
    } else {
        render_regions(request, &missing, factories, store, cancel, priority)?
    };

    let frames = stitch(request, store)?;

    Ok(Bounced {
        path,
        frames,
        rendered,
        reused: request.regions.len() - rendered,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

fn alone<'a>(
    preparation: &'a Mutex<()>,
    cancel: &AtomicBool,
) -> Result<MutexGuard<'a, ()>, String> {
    loop {
        match preparation.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(TryLockError::Poisoned(poisoned)) => return Ok(poisoned.into_inner()),
            Err(TryLockError::WouldBlock) => {}
        }

        if cancel.load(Ordering::Acquire) {
            return Err("cancelled".into());
        }

        std::thread::sleep(PREPARATION_POLL);
    }
}

fn check(request: &BounceRequest) -> Result<(), String> {
    validate_plan(&request.plan).map_err(|error| error.to_string())?;

    let hex = |key: &str| key.len() == 64 && key.bytes().all(|byte| byte.is_ascii_hexdigit());
    let regions = &request.regions;

    if request.plan.tracks.len() != 1 {
        return Err("a prepared track renders a plan of one track".into());
    }

    if request.plan.duration_frames + MAX_TAIL_FRAMES > MAX_STEM_FRAMES {
        return Err("the song is too long to prepare its tracks".into());
    }

    if request.pre_roll_frames > MAX_PRE_ROLL_FRAMES {
        return Err("a prepared track's warm-up is at most 10 s".into());
    }

    if regions.is_empty() || regions.len() > MAX_REGIONS {
        return Err(format!("a prepared track has 1 to {MAX_REGIONS} sections"));
    }

    if !hex(&request.key) || regions.iter().any(|region| !hex(&region.key)) {
        return Err("a prepared track's keys are 64 hex digits".into());
    }

    let mut next = 0;

    for region in regions {
        if region.from_frame != next || region.to_frame < region.from_frame + 2 * JOIN_FRAMES {
            return Err("the sections must follow each other, each longer than its joins".into());
        }

        next = region.to_frame;
    }

    if next != request.plan.duration_frames {
        return Err("the sections must end where the song ends".into());
    }

    Ok(())
}

const URGENT_ENGINES: usize = 3;

const ENGINE_MEMORY_BYTES: u64 = 1 << 30;

const ENGINE_MEMORY_RESERVE_BYTES: u64 = 4 << 30;

fn engines_for_memory() -> usize {
    crate::memory::available_bytes().map_or(URGENT_ENGINES, |free| {
        1 + (free.saturating_sub(ENGINE_MEMORY_RESERVE_BYTES) / ENGINE_MEMORY_BYTES) as usize
    })
}

fn render_regions(
    request: &BounceRequest,
    missing: &[usize],
    factories: EngineFactories,
    store: &BounceStore,
    cancel: &AtomicBool,
    priority: Priority,
) -> Result<usize, String> {
    let engines = if priority == Priority::User {
        URGENT_ENGINES.min(missing.len()).min(engines_for_memory())
    } else {
        1
    };

    if engines <= 1 {
        return render_group(request, missing, factories, store, cancel, priority);
    }

    let groups = balanced(request, missing, engines);

    std::thread::scope(|scope| {
        let workers: Vec<_> = groups
            .iter()
            .map(|group| {
                let factories = factories.clone();

                scope
                    .spawn(move || render_group(request, group, factories, store, cancel, priority))
            })
            .collect();

        workers.into_iter().try_fold(0, |rendered, worker| {
            worker
                .join()
                .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
                .map(|group| rendered + group)
        })
    })
}

fn balanced(request: &BounceRequest, missing: &[usize], count: usize) -> Vec<Vec<usize>> {
    let length = |index: usize| {
        let region = &request.regions[index];

        region.to_frame - region.from_frame
    };
    let mut sorted = missing.to_vec();
    let mut groups: Vec<(u64, Vec<usize>)> = vec![(0, Vec::new()); count];

    sorted.sort_by_key(|index| std::cmp::Reverse(length(*index)));

    for index in sorted {
        let lightest = groups
            .iter_mut()
            .min_by_key(|(frames, _)| *frames)
            .expect("at least one group");

        lightest.0 += length(index);
        lightest.1.push(index);
    }

    groups
        .into_iter()
        .map(|(_, mut group)| {
            group.sort_unstable();
            group
        })
        .filter(|group| !group.is_empty())
        .collect()
}

fn render_group(
    request: &BounceRequest,
    missing: &[usize],
    factories: EngineFactories,
    store: &BounceStore,
    cancel: &AtomicBool,
    priority: Priority,
) -> Result<usize, String> {
    let _scope = nodaw_dsp::offline::cancel_scope(cancel);
    let mut engine = Engine::with_factories(&request.plan, OutputMode::Export, factories)
        .map_err(|error| error.to_string())?;
    let last = request.regions.len() - 1;
    let mut rendered = 0;

    for &index in missing {
        let region = &request.regions[index];
        let preparation = store.preparation(&region.key);
        let _alone = alone(&preparation, cancel)?;

        if store.regions.verify(&region.key).is_some() {
            continue;
        }

        let end = (index != last).then_some(region.to_frame + JOIN_FRAMES);
        let mut writer = store.regions.writer(&region.key)?;

        render_region(
            &mut engine,
            &request.plan,
            Span {
                from: region.from_frame,
                end,
                pre_roll: request.pre_roll_frames,
            },
            &mut writer,
            cancel,
        )?;
        writer.commit()?;
        rendered += 1;
        crate::background::yield_slot_until(priority, Some(cancel));
    }

    Ok(rendered)
}

struct TrackTap {
    samples: Vec<f32>,
}

impl StemSink for TrackTap {
    fn track_stem(&mut self, track: usize, _start: u64, samples: &[f32]) {
        if track == 0 {
            let (left, right) = pan_gains(0.0);

            self.samples.extend(
                samples
                    .chunks_exact(2)
                    .flat_map(|frame| [frame[0] / left, frame[1] / right]),
            );
        }
    }

    fn bus_stem(&mut self, _bus: usize, _start: u64, _samples: &[f32]) {}

    fn master_input(&mut self, _start: u64, _samples: &[f32]) {}
}

struct Span {
    from: u64,
    end: Option<u64>,
    pre_roll: u64,
}

fn render_region(
    engine: &mut Engine,
    plan: &RenderPlan,
    span: Span,
    writer: &mut StemWriter,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let Span {
        from,
        end,
        pre_roll,
    } = span;
    let latency = u64::from(engine.latency_frames());
    let start = from.saturating_sub(pre_roll);
    let song_end = plan.duration_frames;
    let mut output = vec![0.0f32; BLOCK_FRAMES * 2];
    let mut tap = TrackTap {
        samples: Vec::with_capacity(BLOCK_FRAMES * 2),
    };
    let mut rendered = 0u64;
    let mut quiet = 0u64;

    engine.seek(start);
    engine.chase(&chase_events(plan, start));

    loop {
        if cancel.load(Ordering::Acquire) {
            return Err("cancelled".into());
        }

        tap.samples.clear();
        engine.process_stems_only(&mut output, &mut tap);

        if let Some(failure) = engine.failure() {
            return Err(format!("the track could not be prepared: {failure}"));
        }

        let first = (start + rendered) as i64 - latency as i64;
        let frames = (tap.samples.len() / 2) as i64;
        let limit = end.unwrap_or(song_end + MAX_TAIL_FRAMES) as i64;
        let low = (from as i64 - first).clamp(0, frames);
        let high = (limit - first).clamp(low, frames);
        let kept = &tap.samples[low as usize * 2..high as usize * 2];

        writer.write(kept)?;
        rendered += frames as u64;

        let reached = (first + high).max(0) as u64;
        let done = match end {
            Some(end) => reached >= end,
            None => {
                let silent = kept.iter().all(|sample| sample.abs() < SILENT_PEAK);

                quiet = if reached > song_end && silent {
                    quiet + (high - low) as u64
                } else {
                    0
                };

                quiet >= SILENT_HOLD_FRAMES || reached >= song_end + MAX_TAIL_FRAMES
            }
        };

        if done {
            return Ok(());
        }
    }
}

fn stitch(request: &BounceRequest, store: &BounceStore) -> Result<u64, String> {
    let mut writer = store.stems.writer(&request.key)?;
    let join = JOIN_FRAMES as usize;
    let mut carry: Vec<f32> = Vec::new();
    let last = request.regions.len() - 1;

    for (index, region) in request.regions.iter().enumerate() {
        let samples = read(&store.regions.file(&region.key))?;
        let length = (region.to_frame - region.from_frame) as usize;
        let body = if index == last {
            samples.len() / 2
        } else {
            length
        };

        if samples.len() / 2 < body.max(join)
            || (index != last && samples.len() / 2 < length + join)
        {
            return Err("a prepared section is shorter than it should be".into());
        }

        let mut head = samples[..join * 2].to_vec();

        for frame in 0..carry.len() / 2 {
            let weight = (frame as f32 + 0.5) / join as f32;

            for channel in 0..2 {
                let at = frame * 2 + channel;

                head[at] = carry[at] * (1.0 - weight) + head[at] * weight;
            }
        }

        writer.write(&head)?;
        writer.write(&samples[join * 2..body * 2])?;
        carry = if index == last {
            Vec::new()
        } else {
            samples[length * 2..(length + join) * 2].to_vec()
        };
    }

    writer.commit()
}

fn read(file: &std::path::Path) -> Result<Vec<f32>, String> {
    hound::WavReader::open(file)
        .map_err(|error| error.to_string())?
        .into_samples::<f32>()
        .collect::<Result<_, _>>()
        .map_err(|error| error.to_string())
}
