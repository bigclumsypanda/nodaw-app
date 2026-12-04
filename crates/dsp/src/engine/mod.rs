pub mod chase;
pub mod cost;
mod declick;
pub mod graph;
pub mod inserts;
mod lanes;
pub mod mix;
mod output;
mod parallel;
pub mod prepare;
pub mod prepared_diff;
pub mod preview;
pub mod queue;
pub mod reuse;
mod scratch;
pub mod spectrum;
pub mod stems;
mod substitutions;
pub mod track;
pub mod updates;

pub use chase::{chase_events, ChaseEvent};
pub use graph::{EngineEvent, EngineInner, EngineLane, INTERNAL_BLOCK_FRAMES};
pub(crate) use lanes::resolve_lane_list;
pub use lanes::{plan_lane_owners, LaneOwners};
pub use prepared_diff::PreparedDiff;
use prepared_diff::PreparedDiffKind;
pub use preview::PreviewNote;
pub use queue::{bounded, Consumer, Producer};
pub use stems::StemSink;
pub use track::{pan_gains, EngineBus, EngineMaster, EngineTrack, PARAM_RAMP_FRAMES};
pub use updates::{CoalesceOutcome, UpdateCoalescer, MAX_PENDING_EVENT_UPDATES};

use std::collections::BTreeMap;

use crate::diagnostics::Diagnostics;
use crate::dsp::{gain_from_db, Smoothed};
use crate::plan::{Articulation, PlanDiff, PlanError, PlanEvent, PlanEventKind, RenderPlan};
use crate::safety::SafetyStage;
use crate::traits::EngineFactories;

const PREVIEW_RAMP_FRAMES: u32 = 2_400;
pub const CROSSFADE_FRAMES: u32 = 480;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum OutputMode {
    Export,
    Preview { cap_db: f32 },
}

#[derive(Debug)]
pub enum EngineError {
    Plan(PlanError),
    UnknownTrack(String),
    StructuralDiff,
}

impl From<PlanError> for EngineError {
    fn from(error: PlanError) -> Self {
        Self::Plan(error)
    }
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Plan(error) => write!(formatter, "{error}"),
            Self::UnknownTrack(id) => write!(formatter, "unknown track `{id}`"),
            Self::StructuralDiff => write!(
                formatter,
                "structural plan changes go through Engine::prepare/swap"
            ),
        }
    }
}

impl std::error::Error for EngineError {}

pub fn plan_track_index(plan: &RenderPlan) -> BTreeMap<String, u16> {
    let mut index = BTreeMap::new();

    for (position, track) in plan.tracks.iter().enumerate() {
        index.insert(track.id.clone(), position as u16);
    }

    index
}

pub struct PreparedPlan {
    inner: EngineInner,
}

// Drop these off the audio thread. `Plan` is inline on purpose: `swap` must not allocate or free.
#[allow(clippy::large_enum_variant)]
pub enum Reclaimed {
    Plan(EngineInner),
    Events(Vec<EngineEvent>),
    Automation(Vec<EngineLane>),
    Chase(Vec<ChaseEvent>),
    Inserts(Vec<inserts::PreparedInsert>),
    Effect(Box<dyn crate::traits::Effect>),
    Nothing,
}

struct Fading {
    old: EngineInner,
    remaining: u32,
}

pub struct Engine {
    inner: EngineInner,
    fading: Option<Fading>,
    retired: Option<Reclaimed>,
    mode: OutputMode,
    preview_gain: Smoothed,
    safety: SafetyStage,
    diagnostics: Diagnostics,
    fade_scratch: Vec<f32>,
    cost_clock: Option<cost::CostClock>,
}

impl Engine {
    pub fn new(plan: &RenderPlan, mode: OutputMode) -> Result<Self, EngineError> {
        Engine::with_factories(plan, mode, EngineFactories::default())
    }

    pub fn with_factories(
        plan: &RenderPlan,
        mode: OutputMode,
        factories: EngineFactories,
    ) -> Result<Self, EngineError> {
        let prepared = Engine::prepare_with(plan, factories)?;

        Ok(Self::from_prepared(prepared, mode))
    }

    pub fn prepare(plan: &RenderPlan, _mode: OutputMode) -> Result<PreparedPlan, EngineError> {
        Engine::prepare_with(plan, EngineFactories::default())
    }

    pub fn prepare_with(
        plan: &RenderPlan,
        factories: EngineFactories,
    ) -> Result<PreparedPlan, EngineError> {
        Ok(PreparedPlan {
            inner: EngineInner::prepare(plan, &factories)?,
        })
    }

    fn from_prepared(prepared: PreparedPlan, mode: OutputMode) -> Self {
        let preview_gain = match mode {
            OutputMode::Export => Smoothed::new(1.0),
            OutputMode::Preview { cap_db } => {
                let mut gain = Smoothed::new(0.0);
                gain.set_target(gain_from_db(cap_db), PREVIEW_RAMP_FRAMES);

                gain
            }
        };

        let mut engine = Self {
            inner: prepared.inner,
            fading: None,
            retired: None,
            mode,
            preview_gain,
            safety: SafetyStage::new(),
            diagnostics: Diagnostics::new(),
            fade_scratch: vec![0.0; INTERNAL_BLOCK_FRAMES * 2],
            cost_clock: None,
        };

        engine.report_substitutions();

        engine
    }

    fn report_substitutions(&mut self) {
        substitutions::report(&self.inner, &mut self.diagnostics);
    }

    pub fn swap(&mut self, prepared: PreparedPlan, at_frame: u64) -> Reclaimed {
        let mut inner = prepared.inner;
        inner.enter(at_frame);
        inner.cost.set_clock(self.cost_clock);

        self.finish_fade();
        inner.take_state_from(&mut self.inner);

        let old = std::mem::replace(&mut self.inner, inner);
        self.fading = Some(Fading {
            old,
            remaining: CROSSFADE_FRAMES,
        });
        // No safety-stage reset on a swap: resetting its DC blocker and backstop thumps; a seek still resets it.
        self.diagnostics.clear();
        self.report_substitutions();

        Reclaimed::Nothing
    }

    // Offline renders only: the audio thread never waits for other threads.
    pub fn render_tracks_in_parallel(&mut self) {
        self.inner.set_parallel(true);
    }

    pub fn finish_fade(&mut self) {
        if let Some(fading) = self.fading.take() {
            self.retired = Some(Reclaimed::Plan(fading.old));
        }
    }

    pub fn take_retired(&mut self) -> Option<Reclaimed> {
        self.retired.take()
    }

    pub fn take_faded_effect(&mut self) -> Option<Reclaimed> {
        self.inner.take_faded_effect().map(Reclaimed::Effect)
    }

    pub fn prepare_diff(&self, diff: &PlanDiff) -> Result<PreparedDiff, EngineError> {
        match diff {
            PlanDiff::SetTrackParams {
                id,
                gain_db,
                pan,
                mute,
                solo,
            } => {
                let index = *self
                    .inner
                    .track_index
                    .get(id)
                    .ok_or_else(|| EngineError::UnknownTrack(id.clone()))?;

                Ok(PreparedDiff {
                    kind: PreparedDiffKind::TrackParams {
                        index,
                        gain_db: *gain_db,
                        pan: *pan,
                        mute: *mute,
                        solo: *solo,
                    },
                })
            }
            PlanDiff::SetEvents { events } => Ok(PreparedDiff {
                kind: PreparedDiffKind::Events(resolve_event_list(
                    &self.inner.track_index,
                    events,
                )?),
            }),
            PlanDiff::SetEventsRange {
                from_frame,
                to_frame,
                events,
            } => Ok(PreparedDiff {
                kind: PreparedDiffKind::EventsRange {
                    from_frame: *from_frame,
                    to_frame: *to_frame,
                    events: resolve_event_list(&self.inner.track_index, events)?,
                },
            }),
            PlanDiff::SetTimeline {
                duration_frames, ..
            } => Ok(PreparedDiff {
                kind: PreparedDiffKind::Timeline {
                    duration_frames: *duration_frames,
                },
            }),
            PlanDiff::SetAutomation { lanes } => Ok(PreparedDiff {
                kind: PreparedDiffKind::Automation(resolve_lane_list(
                    &self.inner.lane_owners,
                    lanes,
                )?),
            }),
            PlanDiff::ReplacePlan { .. } | PlanDiff::SetInsertParams { .. } => {
                Err(EngineError::StructuralDiff)
            }
        }
    }

    pub fn apply_prepared(&mut self, prepared: PreparedDiff) -> Reclaimed {
        match prepared.kind {
            PreparedDiffKind::TrackParams {
                index,
                gain_db,
                pan,
                mute,
                solo,
            } => {
                let track = &mut self.inner.tracks[index as usize];

                if let Some(gain_db) = gain_db {
                    track.set_fader_db(gain_db);
                }

                if let Some(pan) = pan {
                    track.pan.set_target(pan, PARAM_RAMP_FRAMES);
                }

                if let Some(mute) = mute {
                    track.mute = mute;
                }

                if let Some(solo) = solo {
                    track.solo = solo;
                }

                let any_solo = self.inner.tracks.iter().any(|track| track.solo);

                for track in &mut self.inner.tracks {
                    track.refresh_mute_gain(any_solo);
                }

                Reclaimed::Nothing
            }
            PreparedDiffKind::Events(mut events) => {
                let frame = self.inner.frame;
                let keep = events.partition_point(|event| event.frame < frame);
                events.drain(..keep);
                let old = std::mem::replace(&mut self.inner.events, events);
                self.inner.cursor = 0;

                Reclaimed::Events(old)
            }
            PreparedDiffKind::EventsRange {
                from_frame,
                to_frame,
                events,
            } => self.inner.patch_events(from_frame, to_frame, events),
            PreparedDiffKind::Timeline { duration_frames } => {
                self.inner.duration_frames = duration_frames;

                Reclaimed::Nothing
            }
            PreparedDiffKind::Automation(lanes) => {
                let old = std::mem::replace(&mut self.inner.automation, lanes);
                let frame = self.inner.frame;

                graph::restore_lane_targets(
                    &mut self.inner.tracks,
                    &mut self.inner.buses,
                    &mut self.inner.master,
                    &old,
                );

                for lane in &mut self.inner.automation {
                    lane.cursor = lane
                        .points
                        .partition_point(|point| point.frame <= frame)
                        .saturating_sub(1);
                }

                Reclaimed::Automation(old)
            }
            PreparedDiffKind::Inserts(prepared) => {
                inserts::apply_insert_updates(&mut self.inner, prepared)
            }
        }
    }

    pub fn apply_diff(&mut self, diff: &PlanDiff) -> Result<Reclaimed, EngineError> {
        let prepared = self.prepare_diff(diff)?;

        Ok(self.apply_prepared(prepared))
    }

    pub fn chase(&mut self, chase: &[ChaseEvent]) {
        for event in chase {
            self.inner.apply_chase(*event);
        }
    }

    pub fn needs_compaction(&self) -> bool {
        self.inner.needs_compaction()
    }

    pub fn seek(&mut self, frame: u64) {
        self.finish_fade();
        self.inner.seek(frame);
        self.safety.reset();
        self.diagnostics.clear();
    }

    pub fn wrap(&mut self, frame: u64) {
        if let Some(fading) = self.fading.as_mut() {
            fading.old.wrap(frame);
        }

        self.inner.wrap(frame);
    }

    pub fn set_cost_clock(&mut self, clock: cost::CostClock) {
        self.cost_clock = Some(clock);
        self.inner.cost.set_clock(Some(clock));
    }

    pub fn track_costs(&self) -> &[u32] {
        self.inner.cost.hundredths()
    }

    pub fn process(&mut self, output: &mut [f32]) {
        debug_assert_eq!(output.len() % 2, 0);

        for chunk in output.chunks_mut(INTERNAL_BLOCK_FRAMES * 2) {
            self.process_block(chunk, None, true);
        }
    }

    pub fn process_with_stems(&mut self, output: &mut [f32], stems: &mut dyn StemSink) {
        debug_assert_eq!(output.len() % 2, 0);

        for chunk in output.chunks_mut(INTERNAL_BLOCK_FRAMES * 2) {
            self.process_block(chunk, Some(stems), true);
        }
    }

    // `output` holds the unprotected master mix (no safety stage), which the caller discards.
    pub fn process_stems_only(&mut self, output: &mut [f32], stems: &mut dyn StemSink) {
        debug_assert_eq!(output.len() % 2, 0);

        for chunk in output.chunks_mut(INTERNAL_BLOCK_FRAMES * 2) {
            self.process_block(chunk, Some(stems), false);
        }
    }

    fn process_block(
        &mut self,
        out: &mut [f32],
        mut stems: Option<&mut dyn StemSink>,
        finish: bool,
    ) {
        let frames = out.len() / 2;
        let frame = self.inner.frame;

        if let Some(fading) = self.fading.as_mut() {
            let old_len = frames * 2;
            // New graph first: a plugin instance it took over renders there; the old graph's proxy replays that block.
            self.inner
                .render_block(out, &mut self.diagnostics, stems.as_deref_mut());
            fading.old.render_block(
                &mut self.fade_scratch[..old_len],
                &mut self.diagnostics,
                None::<&mut dyn StemSink>,
            );
            let fade_total = fading.remaining;
            let consumed = (frames as u32).min(fade_total);

            for index in 0..frames {
                let old_weight = if (index as u32) < consumed {
                    (fade_total - index as u32) as f32 / CROSSFADE_FRAMES as f32
                } else {
                    0.0
                };
                let new_weight = 1.0 - old_weight;
                out[index * 2] =
                    self.fade_scratch[index * 2] * old_weight + out[index * 2] * new_weight;
                out[index * 2 + 1] =
                    self.fade_scratch[index * 2 + 1] * old_weight + out[index * 2 + 1] * new_weight;
            }

            fading.remaining = fading.remaining.saturating_sub(frames as u32);

            if fading.remaining == 0 {
                let old = self.fading.take().expect("fading graph").old;
                self.retired = Some(Reclaimed::Plan(old));
            }
        } else {
            self.inner.render_block(out, &mut self.diagnostics, stems);
        }

        if finish {
            self.finish_output(out, frame);
        }
    }

    pub fn frame(&self) -> u64 {
        self.inner.frame
    }

    pub fn failure(&self) -> Option<&str> {
        self.inner.failure()
    }

    pub fn duration_frames(&self) -> u64 {
        self.inner.duration_frames
    }

    pub fn latency_frames(&self) -> u32 {
        self.inner.latency_frames()
    }

    pub fn track_latency_frames(&self) -> u32 {
        self.inner.track_latency_frames()
    }

    pub fn mode(&self) -> OutputMode {
        self.mode
    }

    pub fn diagnostics(&self) -> &Diagnostics {
        &self.diagnostics
    }

    pub fn meters(&self) -> &[f32] {
        &self.inner.meters
    }

    pub fn take_gain_reduction(&mut self) -> &[f32] {
        self.inner.take_gain_reduction()
    }

    pub fn set_spectrum_tap(&mut self, target: Option<(u16, u16)>) {
        self.inner.spectrum.set_target(target);
    }

    pub fn spectrum_tap(&self) -> &spectrum::SpectrumTap {
        &self.inner.spectrum
    }

    pub fn meter_energy(&self) -> &[f32] {
        self.inner.meter_energy()
    }

    pub fn meter_frames(&self) -> u64 {
        self.inner.meter_frames()
    }

    pub fn reset_meters(&mut self) {
        self.inner.reset_meters();
    }

    pub fn track_id(&self, index: u16) -> Option<&str> {
        self.inner.track_id(index)
    }
}

pub fn resolve_event_list(
    track_index: &BTreeMap<String, u16>,
    events: &[PlanEvent],
) -> Result<Vec<EngineEvent>, EngineError> {
    let mut resolved = Vec::with_capacity(events.len());
    let mut previous = 0u64;

    for (position, event) in events.iter().enumerate() {
        if position > 0 && event.frame < previous {
            return Err(EngineError::Plan(PlanError::new(
                format!("events[{position}].frame"),
                "events must be ordered by frame",
            )));
        }

        previous = event.frame;
        let track = *track_index
            .get(event.kind.track())
            .ok_or_else(|| EngineError::UnknownTrack(event.kind.track().to_string()))?;
        resolved.push(EngineEvent {
            frame: event.frame,
            kind: match &event.kind {
                PlanEventKind::NoteOn {
                    id,
                    pitch,
                    velocity,
                    articulation,
                    glide,
                    ..
                } => graph::EngineEventKind::NoteOn {
                    track,
                    id: *id,
                    pitch: *pitch,
                    velocity: *velocity,
                    articulation: articulation.unwrap_or(Articulation::Normal),
                    glide: *glide,
                },
                PlanEventKind::NoteOff { id, pitch, .. } => graph::EngineEventKind::NoteOff {
                    track,
                    id: *id,
                    pitch: *pitch,
                },
                PlanEventKind::Control {
                    controller, value, ..
                } => graph::EngineEventKind::Control {
                    track,
                    controller: *controller,
                    value: *value,
                },
                PlanEventKind::PitchBend { semitones, .. } => graph::EngineEventKind::PitchBend {
                    track,
                    semitones: *semitones,
                },
                PlanEventKind::Midi {
                    status,
                    data1,
                    data2,
                    ..
                } => graph::EngineEventKind::Midi {
                    track,
                    status: *status,
                    data1: *data1,
                    data2: *data2,
                },
            },
        });
    }

    Ok(resolved)
}
