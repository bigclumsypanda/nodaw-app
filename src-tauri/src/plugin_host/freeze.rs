use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use nodaw_dsp::plan::{validate_plan, Articulation, PlanEventKind, RenderPlan};
use nodaw_dsp::traits::{EngineFactories, Instrument, SplitEvent, SplitEventKind};
use sha2::{Digest, Sha256};

use super::frozen::{FrozenStore, MAX_STEM_FRAMES};

const BLOCK: usize = 256;
const MAX_TAIL_FRAMES: u64 = 48_000 * 10;
pub const MAX_FREEZE_FRAMES: u64 = MAX_STEM_FRAMES - MAX_TAIL_FRAMES;
const MAX_PARALLEL: usize = 2;
const FORMAT: &str = "nodaw-frozen-v2";

static RUNNING: AtomicUsize = AtomicUsize::new(0);

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrozenTrack {
    pub path: String,
    pub hash: String,
    pub frames: u64,
}

struct Slot;

impl Slot {
    fn take() -> Option<Self> {
        RUNNING
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |running| {
                (running < MAX_PARALLEL).then_some(running + 1)
            })
            .ok()?;

        Some(Self)
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        RUNNING.fetch_sub(1, Ordering::AcqRel);
    }
}

pub fn freeze_track(
    plan: &RenderPlan,
    track: &str,
    factories: EngineFactories,
    store: &FrozenStore,
    cancel: &AtomicBool,
    prepared: Option<&std::path::Path>,
) -> Result<FrozenTrack, String> {
    validate_plan(plan).map_err(|error| error.to_string())?;

    if plan.duration_frames > MAX_FREEZE_FRAMES {
        return Err(format!(
            "a frozen track is at most {} minutes long",
            MAX_FREEZE_FRAMES / 48_000 / 60
        ));
    }

    let entry = plan
        .tracks
        .iter()
        .find(|entry| entry.id == track)
        .ok_or_else(|| format!("no track `{track}`"))?;
    let _slot =
        Slot::take().ok_or("two tracks are freezing already; try again when one is done")?;
    let events: Vec<(u64, SplitEventKind)> = plan
        .events
        .iter()
        .filter_map(|event| split(&event.kind, track).map(|kind| (event.frame, kind)))
        .collect();
    let instrument_plan = nodaw_dsp::plan::InstrumentPlan {
        gain_db: 0.0,
        ..entry.instrument.clone()
    };
    let hash = hash(plan, &instrument_plan, track)?;
    let path = FrozenStore::engine_path(&hash);

    if let Some(frames) = store.verify(&hash) {
        return Ok(FrozenTrack { path, hash, frames });
    }

    if let Some(frames) = prepared.and_then(|source| store.adopt(&hash, source).ok()) {
        return Ok(FrozenTrack { path, hash, frames });
    }

    let mut instrument = factories.instruments.create(&instrument_plan, 48_000.0)?;

    instrument.set_tempo_map(&plan.tempo_map);

    let frames = render(
        instrument.as_mut(),
        plan.duration_frames,
        &events,
        store,
        &hash,
        cancel,
    )?;

    Ok(FrozenTrack { path, hash, frames })
}

fn hash(
    plan: &RenderPlan,
    instrument: &nodaw_dsp::plan::InstrumentPlan,
    track: &str,
) -> Result<String, String> {
    let mut instrument = serde_json::to_value(instrument).map_err(|error| error.to_string())?;

    if let Some(params) = instrument
        .get_mut("params")
        .and_then(serde_json::Value::as_object_mut)
    {
        params.remove("node");
    }

    let mut hasher = Sha256::new();

    hasher.update(FORMAT);
    hasher.update(serde_json::to_vec(&instrument).map_err(|error| error.to_string())?);

    for event in plan
        .events
        .iter()
        .filter(|event| split(&event.kind, track).is_some())
    {
        hasher.update(serde_json::to_vec(event).map_err(|error| error.to_string())?);
    }

    hasher.update(serde_json::to_vec(&plan.tempo_map).map_err(|error| error.to_string())?);
    hasher.update(plan.duration_frames.to_le_bytes());

    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

fn render(
    instrument: &mut dyn Instrument,
    duration: u64,
    events: &[(u64, SplitEventKind)],
    store: &FrozenStore,
    hash: &str,
    cancel: &AtomicBool,
) -> Result<u64, String> {
    let _scope = nodaw_dsp::offline::cancel_scope(cancel);
    let latency = u64::from(instrument.latency_frames());
    let end = duration
        .checked_add(latency)
        .ok_or("the track is too long")?;
    let limit = end
        .checked_add(MAX_TAIL_FRAMES)
        .ok_or("the track is too long")?;
    let mut writer = store.writer(hash)?;
    let mut block = vec![0.0f32; BLOCK * 2];
    let mut due = Vec::with_capacity(64);
    let mut next = 0usize;
    let mut position = 0u64;

    fail_on(instrument)?;

    while position < end || (instrument.is_active() && position < limit) {
        if cancel.load(Ordering::Relaxed) {
            return Err("the freeze was canceled".into());
        }

        let frames = (limit - position).min(BLOCK as u64) as usize;
        due.clear();

        while let Some((frame, kind)) = events
            .get(next)
            .filter(|(frame, _)| *frame < position + frames as u64)
        {
            due.push(SplitEvent {
                frame: frame.saturating_sub(position) as usize,
                kind: *kind,
            });
            next += 1;
        }

        instrument.render(&due, &mut block[..frames * 2], 48_000.0);
        fail_on(instrument)?;

        let skip = latency.saturating_sub(position).min(frames as u64) as usize;

        writer.write(&block[skip * 2..frames * 2])?;
        position += frames as u64;
    }

    writer.commit()
}

fn fail_on(instrument: &dyn Instrument) -> Result<(), String> {
    match instrument.failure() {
        Some(failure) => Err(format!("the freeze failed: {failure}")),
        None => Ok(()),
    }
}

fn split(kind: &PlanEventKind, track: &str) -> Option<SplitEventKind> {
    match kind {
        PlanEventKind::NoteOn {
            track: owner,
            id,
            pitch,
            velocity,
            articulation,
            glide,
        } if owner == track => Some(SplitEventKind::NoteOn {
            id: *id,
            pitch: *pitch,
            velocity: *velocity,
            articulation: articulation.unwrap_or(Articulation::Normal),
            glide: *glide,
        }),
        PlanEventKind::NoteOff {
            track: owner,
            id,
            pitch,
        } if owner == track => Some(SplitEventKind::NoteOff {
            id: *id,
            pitch: *pitch,
        }),
        PlanEventKind::Control {
            track: owner,
            controller,
            value,
        } if owner == track => Some(SplitEventKind::Control {
            controller: *controller,
            value: *value,
        }),
        PlanEventKind::PitchBend {
            track: owner,
            semitones,
        } if owner == track => Some(SplitEventKind::PitchBend {
            semitones: *semitones,
        }),
        PlanEventKind::Midi {
            track: owner,
            status,
            data1,
            data2,
        } if owner == track => Some(SplitEventKind::Midi {
            status: *status,
            data1: *data1,
            data2: *data2,
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_freeze_plays_and_keys_the_raw_midi_of_its_track() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let entry = &plan.tracks[0];
        let before = hash(&plan, &entry.instrument, &entry.id).expect("hash");
        let kind = PlanEventKind::Midi {
            track: entry.id.clone(),
            status: 0xc0,
            data1: 5,
            data2: 0,
        };

        assert!(matches!(
            split(&kind, &entry.id),
            Some(SplitEventKind::Midi {
                status: 0xc0,
                data1: 5,
                ..
            })
        ));

        let mut changed = plan.clone();

        changed
            .events
            .insert(0, nodaw_dsp::plan::PlanEvent { frame: 0, kind });

        assert_ne!(
            before,
            hash(&changed, &entry.instrument, &entry.id).expect("hash"),
            "a program change is another freeze"
        );
    }
}
