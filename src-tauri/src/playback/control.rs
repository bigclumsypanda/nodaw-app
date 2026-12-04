use std::collections::{BTreeMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::Duration;

use nodaw_dsp::engine::reuse::InstrumentPool;
use nodaw_dsp::engine::{
    plan_track_index, ChaseEvent, Consumer, Engine, PreparedDiff, PreparedPlan, PreviewNote,
    Producer, Reclaimed, UpdateCoalescer,
};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::{PlanDiff, RenderPlan};
use nodaw_dsp::traits::EngineFactories;

use super::prepare::{PreparedUpdate, SnapshotUpdate};
use super::telemetry::{Telemetry, TelemetrySnapshot};

pub type TelemetryEmitter = Arc<dyn Fn(TelemetrySnapshot) + Send + Sync>;

const TELEMETRY_IDLE_HEARTBEAT_TICKS: u32 = 30;

pub type Emitter = TelemetryEmitter;

// Plans travel by value (no Box) so the audio callback never frees a heap allocation.
#[allow(clippy::large_enum_variant)]
pub enum EngineUpdate {
    Diff(PreparedDiff),
    Swap(PreparedPlan, u64, Vec<ChaseEvent>),
    Seek {
        frame: u64,
        chase: Vec<ChaseEvent>,
    },
    SetPlaying(bool),
    SetLoop {
        range: Option<(u64, u64)>,
        chase: Vec<ChaseEvent>,
    },
    Preview(PreviewNote),
}

pub const MAX_PENDING_UPDATES: usize = 64;

pub const EVENT_UPDATES_BEFORE_COLLAPSE: usize = 16;

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackStatus {
    pub state: String,
    pub detail: String,
    pub channel: String,
    pub sample_rate: u32,
    pub buffer_frames: u32,
    pub playing: bool,
    pub position_frames: u64,
    pub loop_start: Option<u64>,
    pub loop_end: Option<u64>,
    pub xruns: u64,
    pub pending_updates: usize,
    pub dropped_updates: u64,
    pub leaked_reclaims: u64,
    pub has_plan: bool,
    pub device_id: Option<String>,
    pub generation: u64,
    pub structural_swaps: u64,
    pub in_place_inserts: u64,
}

pub(crate) struct Control {
    pub(crate) plan: Option<Arc<RenderPlan>>,
    pub(crate) track_index: BTreeMap<String, u16>,
    pub(crate) playing: bool,
    pub(crate) loop_range: Option<(u64, u64)>,
    pub(crate) loop_chase: Vec<ChaseEvent>,
    pub(crate) position: u64,
    pub(crate) buffer_frames: u32,
    pub(crate) producer: Option<Producer<EngineUpdate>>,
    pub(crate) coalescer: UpdateCoalescer,
    pub(crate) pending: VecDeque<EngineUpdate>,
    pub(crate) pending_dropped: u64,
    pub(crate) event_updates_since_full: usize,
    pub(crate) reclaimed: Option<Consumer<Reclaimed>>,
    pub(crate) state: String,
    pub(crate) detail: String,
    pub(crate) channel: String,
    pub(crate) sample_rate: u32,
    pub(crate) device_buffer_frames: u32,
    pub(crate) device_id: Option<String>,
    pub(crate) rebuild_requested: bool,
    pub(crate) generation: u64,
    pub(crate) reclaimed_drained: u64,
    pub(crate) structural_swaps: u64,
    pub(crate) in_place_inserts: u64,
}

impl Control {
    pub(crate) fn new() -> Self {
        Self {
            plan: None,
            track_index: BTreeMap::new(),
            playing: false,
            loop_range: None,
            loop_chase: Vec::new(),
            position: 0,
            buffer_frames: 256,
            producer: None,
            coalescer: UpdateCoalescer::new(),
            pending: VecDeque::new(),
            pending_dropped: 0,
            event_updates_since_full: 0,
            reclaimed: None,
            state: "stopped".into(),
            detail: "no plan loaded".into(),
            channel: String::new(),
            sample_rate: 0,
            device_buffer_frames: 0,
            device_id: None,
            rebuild_requested: false,
            structural_swaps: 0,
            in_place_inserts: 0,
            generation: 0,
            reclaimed_drained: 0,
        }
    }

    pub(crate) fn enqueue(&mut self, update: EngineUpdate) {
        if self.pending.len() >= MAX_PENDING_UPDATES {
            let position = self
                .pending
                .iter()
                .position(|candidate| !matches!(candidate, EngineUpdate::Swap(..)))
                .unwrap_or(0);

            self.pending.remove(position);
            self.pending_dropped = self.pending_dropped.saturating_add(1);
        }

        self.pending.push_back(update);
    }
}

pub(crate) struct Inner {
    pub(crate) control: Mutex<Control>,
    pub(crate) command: Mutex<()>,
    pub(crate) telemetry: Arc<Telemetry>,
    pub(crate) emitter: Mutex<Option<Emitter>>,
    pub(crate) reclaim_signal: Arc<(Mutex<()>, Condvar)>,
    pub(crate) content_root: Mutex<Option<PathBuf>>,
    pub(crate) instruments: Arc<InstrumentPool>,
    pub(crate) light: std::sync::atomic::AtomicBool,
}

pub struct PlaybackService {
    pub(crate) inner: Arc<Inner>,
}

impl Default for PlaybackService {
    fn default() -> Self {
        Self::new()
    }
}

impl PlaybackService {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Inner {
                control: Mutex::new(Control::new()),
                command: Mutex::new(()),
                telemetry: Arc::new(Telemetry::new()),
                emitter: Mutex::new(None),
                reclaim_signal: super::device::reclaim_signal(),
                content_root: Mutex::new(None),
                instruments: Arc::new(InstrumentPool::new()),
                light: std::sync::atomic::AtomicBool::new(false),
            }),
        }
    }

    pub fn set_content_root(&self, root: PathBuf) {
        *self.inner.content_root.lock().expect("content root lock") = Some(root);
    }

    pub(crate) fn engine_factories(&self) -> EngineFactories {
        let root = self
            .inner
            .content_root
            .lock()
            .expect("content root lock")
            .clone();
        let defaults = EngineFactories::default();
        let light = self.inner.light.load(std::sync::atomic::Ordering::Relaxed);
        let instruments = if light {
            DefaultInstrumentFactory::light(root)
        } else {
            DefaultInstrumentFactory::new(root)
        };

        crate::plugin_host::wrap(
            EngineFactories {
                instruments: self.inner.instruments.factory(Arc::new(instruments)),
                effects: defaults.effects,
            },
            &crate::plugin_host::plugins(),
            crate::plugin_host::Mode::Live,
        )
    }

    pub fn set_emitter(&self, emitter: Emitter) {
        *self.inner.emitter.lock().expect("emitter lock") = Some(emitter);
    }

    pub fn start(self: &Arc<Self>) {
        let supervisor = Arc::clone(self);

        thread::Builder::new()
            .name("nodaw-playback-supervisor".into())
            .spawn(move || super::supervisor::supervise(&supervisor))
            .expect("playback supervisor thread");

        let drainer = Arc::clone(self);

        thread::Builder::new()
            .name("nodaw-playback-reclaim".into())
            .spawn(move || loop {
                {
                    let (lock, condvar) = &*drainer.inner.reclaim_signal;
                    let guard = lock.lock().expect("reclaim signal");
                    let _ = condvar.wait_timeout(guard, Duration::from_millis(20));
                }

                let mut control = drainer.inner.control.lock().expect("playback lock");

                PlaybackService::drain_reclaimed(&mut control);
            })
            .expect("playback reclaim thread");

        if let Some(emitter) = self.inner.emitter.lock().expect("emitter lock").clone() {
            let telemetry = Arc::clone(&self.inner.telemetry);

            thread::Builder::new()
                .name("nodaw-playback-telemetry".into())
                .spawn(move || {
                    let mut last: Option<TelemetrySnapshot> = None;
                    let mut unchanged = 0_u32;

                    loop {
                        thread::sleep(Duration::from_millis(33));

                        let snapshot = telemetry.snapshot();

                        telemetry.reset_gain_reduction();
                        crate::background::set_playback_load((snapshot.load.p99 * 10.0) as u32);

                        let same = last
                            .as_ref()
                            .is_some_and(|previous| previous.same_view(&snapshot));

                        if same && unchanged < TELEMETRY_IDLE_HEARTBEAT_TICKS {
                            unchanged += 1;
                            continue;
                        }

                        unchanged = 0;
                        last = Some(snapshot.clone());
                        emitter(snapshot);
                    }
                })
                .expect("playback telemetry thread");
        }
    }

    pub fn load_plan(&self, plan: RenderPlan) -> Result<(), String> {
        let shared = Arc::new(plan);
        let prepared = crate::background::prepare_live(|| {
            Engine::prepare_with(&shared, self.engine_factories())
        })
        .map_err(|error| format!("cannot prepare plan: {error}"))?;
        let _serial = self.inner.command.lock().expect("command lock");

        {
            let mut control = self.inner.control.lock().expect("playback lock");
            control.track_index = plan_track_index(&shared);
            control.plan = Some(Arc::clone(&shared));
            control.coalescer = UpdateCoalescer::new();
            control.pending.clear();
            control.pending_dropped = 0;
            control.event_updates_since_full = 0;
            control.position = 0;
            control.playing = false;
            control.loop_range = None;
            control.loop_chase = Vec::new();
            control.state = "ready".into();
            control.detail = String::new();
            control.generation = control.generation.wrapping_add(1);
            control
                .pending
                .push_back(EngineUpdate::Swap(prepared, 0, Vec::new()));
            control.pending.push_back(EngineUpdate::SetPlaying(false));
            control.pending.push_back(EngineUpdate::SetLoop {
                range: None,
                chase: Vec::new(),
            });
        }

        self.flush_pending()
    }

    pub fn apply_diff(&self, diff: PlanDiff) -> Result<(), String> {
        self.apply_diffs(vec![diff])
    }

    pub fn apply_diffs(&self, diffs: Vec<PlanDiff>) -> Result<(), String> {
        let _serial = self.inner.command.lock().expect("command lock");

        let (base_index, base_position, event_updates_since_full, staged, base_plan) = {
            let mut control = self.inner.control.lock().expect("playback lock");

            let Some(plan) = control.plan.clone() else {
                return Err("no plan loaded".into());
            };

            for diff in diffs {
                control.coalescer.push(diff);
            }

            (
                control.track_index.clone(),
                control.position,
                control.event_updates_since_full,
                control.coalescer.drain(),
                plan,
            )
        };

        let mut working_index = base_index;
        let mut working_plan = base_plan;
        let mut prepared: Vec<PreparedUpdate> = Vec::with_capacity(staged.len());
        let mut batch_event_updates = 0usize;

        for (position, diff) in staged.iter().enumerate() {
            match self.prepare_one(diff, &working_index, base_position, &working_plan) {
                Ok(item) => {
                    if let Some(replacement_index) = &item.replacement_index {
                        working_index = replacement_index.clone();
                        batch_event_updates = 0;
                    }

                    if let SnapshotUpdate::Replaced(plan) = &item.snapshot {
                        working_plan = Arc::clone(plan);
                    }

                    if item.is_event {
                        batch_event_updates += 1;
                    }

                    prepared.push(item);
                }
                Err(message) => {
                    let mut control = self.inner.control.lock().expect("playback lock");

                    for remaining in &staged[position..] {
                        control.coalescer.push(remaining.clone());
                    }

                    return Err(message);
                }
            }
        }

        let collapse_events =
            event_updates_since_full + batch_event_updates >= EVENT_UPDATES_BEFORE_COLLAPSE;

        {
            let mut control = self.inner.control.lock().expect("playback lock");

            for item in &prepared {
                Self::apply_snapshot(&mut control, &item.snapshot);
            }

            let mut collapsed = false;

            if collapse_events {
                let (events, index) = {
                    let plan = control.plan.as_ref().expect("plan present");

                    (plan.events.clone(), control.track_index.clone())
                };

                if let Ok(full) = PreparedDiff::events(&index, &events) {
                    control.pending.push_back(EngineUpdate::Diff(full));
                    control.event_updates_since_full = 0;
                    collapsed = true;
                }
            }

            for item in prepared {
                if matches!(item.update, EngineUpdate::Swap(..)) {
                    control.structural_swaps += 1;
                }

                if matches!(item.snapshot, SnapshotUpdate::Inserts(_)) {
                    control.in_place_inserts += 1;
                }

                if matches!(item.update, EngineUpdate::Swap(..)) {
                    control.event_updates_since_full = 0;
                    control.enqueue(item.update);
                    continue;
                }

                if item.is_event {
                    if collapsed {
                        continue;
                    }

                    control.event_updates_since_full =
                        control.event_updates_since_full.saturating_add(1);
                }

                control.enqueue(item.update);
            }
        }

        self.flush_pending()
    }

    pub(crate) fn flush_pending(&self) -> Result<(), String> {
        let mut control = self.inner.control.lock().expect("playback lock");
        let mut blocked = VecDeque::new();

        while let Some(update) = control.pending.pop_front() {
            match control.producer.as_mut() {
                Some(producer) => {
                    if let Err(returned) = producer.try_push(update) {
                        blocked.push_back(returned);
                    }
                }
                None => blocked.push_back(update),
            }
        }

        control.pending = blocked;

        Ok(())
    }

    pub(crate) fn drain_reclaimed(control: &mut Control) {
        let Some(reclaimed) = control.reclaimed.as_mut() else {
            return;
        };
        let mut retired_graph = false;

        while let Some(part) = reclaimed.try_pop() {
            retired_graph |= matches!(part, Reclaimed::Plan(_));
            control.reclaimed_drained = control.reclaimed_drained.wrapping_add(1);
        }

        if retired_graph {
            crate::memory::release_soon();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Control, EngineUpdate, MAX_PENDING_UPDATES};
    use nodaw_dsp::engine::PreparedDiff;

    #[test]
    fn pending_queue_is_bounded_and_counts_drops() {
        let mut control = Control::new();

        for _ in 0..MAX_PENDING_UPDATES + 10 {
            control.enqueue(EngineUpdate::Diff(PreparedDiff::track_params(
                0,
                Some(-3.0),
                None,
                None,
                None,
            )));
        }

        assert_eq!(control.pending.len(), MAX_PENDING_UPDATES);
        assert_eq!(control.pending_dropped, 10);
    }
}
