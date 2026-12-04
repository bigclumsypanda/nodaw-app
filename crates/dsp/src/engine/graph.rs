use std::collections::BTreeMap;

use crate::diagnostics::Diagnostics;
use crate::dsp::gain_from_db;
use crate::engine::cost::TrackCost;
use crate::engine::mix::{
    accumulate_track, finish_master, mix_buses, render_track, LaneFeed, MixSums,
};
use crate::engine::parallel::render_independent_tracks;
use crate::engine::prepare::{
    build_effects, bus_index, bus_order, track_render_order, SidechainIndex,
};
use crate::engine::scratch::Scratch;
use crate::engine::spectrum::SpectrumTap;
use crate::engine::stems::StemSink;
use crate::engine::track::{EngineBus, EngineInsert, EngineMaster, EngineTrack, TrackLane};
use crate::engine::Reclaimed;
use crate::plan::Articulation;
use crate::plan::{
    validate_plan, AutomationPoint, AutomationTarget, RenderPlan, INTERNAL_SAMPLE_RATE,
};
use crate::traits::{EngineFactories, SplitEvent};

mod automation;
pub(crate) use automation::restore_lane_targets;
mod meters;
mod split;
use split::split_event;
mod transport;

pub const INTERNAL_BLOCK_FRAMES: usize = 256;

#[derive(Clone, Copy, Debug)]
pub struct EngineEvent {
    pub frame: u64,
    pub kind: EngineEventKind,
}

#[derive(Clone, Copy, Debug)]
pub enum EngineEventKind {
    NoteOn {
        track: u16,
        id: u64,
        pitch: u8,
        velocity: u8,
        articulation: Articulation,
        glide: bool,
    },
    NoteOff {
        track: u16,
        id: u64,
        pitch: u8,
    },
    Control {
        track: u16,
        controller: u8,
        value: u8,
    },
    PitchBend {
        track: u16,
        semitones: f32,
    },
    Midi {
        track: u16,
        status: u8,
        data1: u8,
        data2: u8,
    },
}

pub struct EngineLane {
    pub track: u16,
    pub target: AutomationTarget,
    pub points: Vec<AutomationPoint>,
    pub cursor: usize,
    pub values: Vec<f32>,
}

pub const MAX_EVENT_PATCHES: usize = 32;

struct EventPatch {
    from: u64,
    to: u64,
    events: Vec<EngineEvent>,
    cursor: usize,
}

pub struct EngineInner {
    pub sample_rate: f32,
    pub frame: u64,
    pub duration_frames: u64,
    pub tracks: Vec<EngineTrack>,
    pub buses: Vec<EngineBus>,
    bus_order: Vec<usize>,
    pub master: EngineMaster,
    pub events: Vec<EngineEvent>,
    pub cursor: usize,
    pub automation: Vec<EngineLane>,
    pub track_index: BTreeMap<String, u16>,
    pub lane_owners: crate::engine::LaneOwners,
    track_order: Vec<usize>,
    pub meters: Vec<f32>,
    meter_energy: Vec<f32>,
    gain_reduction: Vec<f32>,
    meter_frames: u64,
    event_patches: Vec<EventPatch>,
    needs_compaction: bool,
    max_latency: u32,
    track_latency: u32,
    scratch: Scratch,
    lanes: Vec<TrackLane>,
    parallel: bool,
    pub(super) hold_transport: bool,
    pub(super) spectrum: SpectrumTap,
    pub(super) cost: TrackCost,
    pub(crate) faded_pending: u32,
}

impl EngineInner {
    pub fn set_parallel(&mut self, parallel: bool) {
        self.parallel = parallel;
    }

    pub fn prepare(
        plan: &RenderPlan,
        factories: &EngineFactories,
    ) -> Result<Self, crate::engine::EngineError> {
        validate_plan(plan)?;
        let index = bus_index(plan);
        let bus_order = bus_order(plan, &index)?;
        let bus_count = plan.buses.len();
        let mut track_index = BTreeMap::new();

        for (position, track) in plan.tracks.iter().enumerate() {
            track_index.insert(track.id.clone(), position as u16);
        }

        let sidechains = SidechainIndex {
            tracks: &track_index,
            buses: &index,
        };
        let mut downstream = vec![0u32; bus_count];
        let mut bus_slots: Vec<Option<EngineBus>> = (0..bus_count).map(|_| None).collect();
        let mut bus_inserts: Vec<Vec<EngineInsert>> =
            crate::engine::parallel::side_by_side(&plan.buses, true, |(position, bus)| {
                build_effects(
                    &factories.effects,
                    &bus.inserts,
                    &format!("buses[{position}].inserts"),
                    &sidechains,
                    &plan.tempo_map,
                )
            })?;

        for &position in &bus_order {
            let bus = &plan.buses[position];
            let inserts = std::mem::take(&mut bus_inserts[position]);
            let own = inserts
                .iter()
                .map(|insert| insert.effect.latency_frames())
                .sum::<u32>();
            let parent = index.get(bus.output.as_str()).copied();
            downstream[position] = own + parent.map(|parent| downstream[parent]).unwrap_or(0);
            bus_slots[position] = Some(EngineBus {
                id: bus.id.clone(),
                gain: crate::dsp::Smoothed::new(gain_from_db(bus.gain_db)),
                pan: bus.pan,
                mute: bus.mute,
                output: parent,
                inserts,
                downstream_latency: downstream[position],
            });
        }

        let buses = bus_slots
            .into_iter()
            .map(|bus| bus.expect("every bus is built"))
            .collect();
        let any_solo = plan.tracks.iter().any(|track| track.solo);
        let mut tracks = Vec::with_capacity(plan.tracks.len());
        let mut totals = Vec::with_capacity(plan.tracks.len());
        let mut lanes = Vec::with_capacity(plan.tracks.len());

        let built = crate::engine::parallel::create_tracks(plan, factories, |position, track| {
            build_effects(
                &factories.effects,
                &track.inserts,
                &format!("tracks[{position}].inserts"),
                &sidechains,
                &plan.tempo_map,
            )
        })?;

        for (track, (mut instrument, inserts)) in plan.tracks.iter().zip(built) {
            instrument.set_tempo_map(&plan.tempo_map);
            let own = instrument.latency_frames()
                + inserts
                    .iter()
                    .map(|insert| insert.effect.latency_frames())
                    .sum::<u32>();
            let bus = index.get(track.bus.as_str()).copied();
            let sends = track
                .sends
                .iter()
                .map(|send| {
                    (
                        index[send.bus.as_str()],
                        crate::dsp::Smoothed::new(gain_from_db(send.gain_db)),
                    )
                })
                .collect();
            let send_gains = track
                .sends
                .iter()
                .map(|send| gain_from_db(send.gain_db))
                .collect();
            let feeds: Vec<u32> = std::iter::once(bus.map(|bus| downstream[bus]).unwrap_or(0))
                .chain(
                    track
                        .sends
                        .iter()
                        .map(|send| downstream[index[send.bus.as_str()]]),
                )
                .collect();
            let path = feeds.iter().copied().max().unwrap_or(0);
            totals.push(own + path);
            lanes.push(TrackLane::new(
                INTERNAL_BLOCK_FRAMES,
                crate::engine::parallel::renders_independently(&inserts),
            ));
            tracks.push(EngineTrack {
                id: track.id.clone(),
                instrument,
                inserts,
                latency_frames: own,
                compensation_left: crate::dsp::DelayLine::new(1),
                compensation_right: crate::dsp::DelayLine::new(1),
                base_gain_db: track.gain_db,
                fader: crate::dsp::Smoothed::new(gain_from_db(track.gain_db)),
                mute_gain: crate::dsp::Smoothed::new(1.0),
                pan: crate::dsp::Smoothed::new(track.pan),
                mute: track.mute,
                solo: track.solo,
                bus: bus.unwrap_or(usize::MAX),
                sends,
                send_gains,
                feed_delays: feed_delays(&feeds, path),
                param_curves: crate::traits::ParamId::ALL
                    .iter()
                    .map(|_| Vec::with_capacity(INTERNAL_BLOCK_FRAMES))
                    .collect(),
                declick: Default::default(),
            });
        }

        let max_total = totals.iter().copied().max().unwrap_or(0);

        for (position, track) in tracks.iter_mut().enumerate() {
            let needed = (max_total - totals[position]) as usize;
            track.compensation_left = crate::dsp::DelayLine::new(needed + 1);
            track.compensation_right = crate::dsp::DelayLine::new(needed + 1);
            track.compensation_left.set_delay(needed);
            track.compensation_right.set_delay(needed);
            track.refresh_mute_gain(any_solo);
            track.mute_gain.snap(track.mute_gain.target());
        }

        let track_order = track_render_order(&tracks)?;

        let events = crate::engine::resolve_event_list(&track_index, &plan.events)?;
        let lane_owners = crate::engine::plan_lane_owners(plan);
        let automation = crate::engine::resolve_lane_list(&lane_owners, &plan.automation)?;
        let track_count = plan.tracks.len();
        let master_inserts = build_effects(
            &factories.effects,
            &plan.master.inserts,
            "master.inserts",
            &sidechains,
            &plan.tempo_map,
        )?;
        let master_latency = master_inserts
            .iter()
            .map(|insert| insert.effect.latency_frames())
            .sum::<u32>();
        let max_latency = max_total.saturating_add(master_latency);

        Ok(Self {
            sample_rate: INTERNAL_SAMPLE_RATE as f32,
            frame: 0,
            duration_frames: plan.duration_frames,
            tracks,
            buses,
            bus_order,
            master: EngineMaster {
                gain: crate::dsp::Smoothed::new(gain_from_db(plan.master.gain_db)),
                inserts: master_inserts,
            },
            events,
            cursor: 0,
            automation,
            track_index,
            lane_owners,
            track_order,
            meters: vec![0.0; track_count + 2],
            meter_energy: vec![0.0; track_count + 2],
            gain_reduction: vec![0.0; track_count],
            meter_frames: 0,
            event_patches: Vec::with_capacity(MAX_EVENT_PATCHES),
            needs_compaction: false,
            max_latency,
            track_latency: max_total,
            lanes,
            parallel: false,
            hold_transport: false,
            scratch: Scratch::new(track_count, bus_count),
            cost: TrackCost::new(track_count),
            spectrum: SpectrumTap::new(),
            faded_pending: 0,
        })
    }

    pub fn track_id(&self, index: u16) -> Option<&str> {
        self.tracks
            .get(index as usize)
            .map(|track| track.id.as_str())
    }

    pub fn latency_frames(&self) -> u32 {
        self.max_latency
    }

    pub fn track_latency_frames(&self) -> u32 {
        self.track_latency
    }

    // Non-finite track output resets its inserts: a NaN in a delay would otherwise recirculate forever.
    pub fn render_block<S: StemSink + ?Sized>(
        &mut self,
        out: &mut [f32],
        diagnostics: &mut Diagnostics,
        mut stems: Option<&mut S>,
    ) {
        let frames = out.len() / 2;
        debug_assert!(frames <= INTERNAL_BLOCK_FRAMES);
        let block = INTERNAL_BLOCK_FRAMES;
        let start = self.frame;

        if !self.hold_transport {
            self.dispatch_events(frames, start);
            self.evaluate_automation(frames, block, start);
        }

        let sample_rate = self.sample_rate;
        let automation = &self.automation;
        let scratch = &mut self.scratch;
        let tracks = &mut self.tracks;
        let buses = &mut self.buses;
        let bus_order = &self.bus_order;
        let track_order = &self.track_order;
        let master = &mut self.master;
        let meters = &mut self.meters;
        let meter_energy = &mut self.meter_energy;
        let bus_count = buses.len();
        scratch.bus_left[..bus_count * block].fill(0.0);
        scratch.bus_right[..bus_count * block].fill(0.0);
        scratch.master_left[..frames].fill(0.0);
        scratch.master_right[..frames].fill(0.0);

        if self.parallel {
            render_independent_tracks(
                tracks,
                &mut self.lanes,
                meters,
                meter_energy,
                |track_index| {
                    scratch.track_block(track_index, frames, sample_rate, start, false, automation)
                },
            );
        }

        for &track_index in track_order {
            let lane = &mut self.lanes[track_index];

            if !(self.parallel && lane.independent) {
                let input =
                    scratch.track_block(track_index, frames, sample_rate, start, true, automation);
                let timed = self.cost.begin(track_index);

                render_track(
                    &mut tracks[track_index],
                    lane,
                    &input,
                    (&mut meters[track_index], &mut meter_energy[track_index]),
                    Some(&mut self.spectrum),
                );

                if let Some(started) = timed {
                    self.cost.end(track_index, started, frames, sample_rate);
                }
            }

            accumulate_track(
                &mut tracks[track_index],
                track_index as u16,
                lane,
                (automation, start),
                frames,
                block,
                &mut MixSums {
                    bus_left: &mut scratch.bus_left,
                    bus_right: &mut scratch.bus_right,
                    master_left: &mut scratch.master_left,
                    master_right: &mut scratch.master_right,
                },
                &mut scratch.track_post,
                diagnostics,
            );

            if let Some(sink) = &mut stems {
                let post = track_index * block * 2;

                sink.track_stem(
                    track_index,
                    start,
                    &scratch.track_post[post..post + frames * 2],
                );
            }
        }

        mix_buses(
            buses,
            bus_order,
            frames,
            block,
            &mut scratch.stereo_a,
            &mut scratch.stereo_b,
            &mut scratch.bus_left,
            &mut scratch.bus_right,
            &mut scratch.master_left,
            &mut scratch.master_right,
            &scratch.track_post,
            &mut scratch.bus_post,
            &mut scratch.bus_post_prev,
            sample_rate,
            (automation, start, tracks.len()),
        );

        if let Some(sink) = &mut stems {
            for bus_index in 0..bus_count {
                let post = bus_index * block * 2;

                sink.bus_stem(bus_index, start, &scratch.bus_post[post..post + frames * 2]);
            }

            for index in 0..frames {
                scratch.stereo_b[index * 2] = scratch.master_left[index];
                scratch.stereo_b[index * 2 + 1] = scratch.master_right[index];
            }

            sink.master_input(start, &scratch.stereo_b[..frames * 2]);
        }

        let (_, master_energy) = meter_energy.split_at_mut(tracks.len());
        let (master_energy_left, master_energy_right) = master_energy.split_at_mut(1);

        finish_master(
            master,
            meters,
            &mut master_energy_left[0],
            &mut master_energy_right[0],
            tracks.len(),
            out,
            frames,
            &mut scratch.stereo_a,
            &mut scratch.stereo_b,
            &scratch.master_left,
            &scratch.master_right,
            &scratch.track_post,
            &scratch.bus_post,
            block,
            &LaneFeed {
                track: (tracks.len() + bus_count) as u16,
                lanes: automation,
                start_frame: start,
            },
        );
        if !self.hold_transport {
            self.frame += frames as u64;
        }

        self.cost.advance();
        self.meter_frames = self.meter_frames.saturating_add(frames as u64);
    }

    pub fn apply_chase(&mut self, event: crate::engine::chase::ChaseEvent) {
        let (track, first, second) = event.split();
        let instrument = &mut self.tracks[track as usize].instrument;

        instrument.handle_event(first);

        if let Some(second) = second {
            instrument.handle_event(second);
        }
    }

    pub fn patch_events(
        &mut self,
        from_frame: u64,
        to_frame: u64,
        mut events: Vec<EngineEvent>,
    ) -> Reclaimed {
        let frame = self.frame;
        let keep = events.partition_point(|event| event.frame < frame);
        events.drain(..keep);

        if self.event_patches.len() >= MAX_EVENT_PATCHES {
            let oldest = self.event_patches.remove(0);
            self.needs_compaction = true;
            self.event_patches.push(EventPatch {
                from: from_frame,
                to: to_frame,
                events,
                cursor: 0,
            });

            return Reclaimed::Events(oldest.events);
        }

        self.event_patches.push(EventPatch {
            from: from_frame,
            to: to_frame,
            events,
            cursor: 0,
        });

        Reclaimed::Nothing
    }

    pub fn needs_compaction(&self) -> bool {
        self.needs_compaction
            || self.effects().any(|effect| effect.needs_rebuild())
            || self
                .tracks
                .iter()
                .any(|track| track.instrument.needs_rebuild())
    }

    pub fn failure(&self) -> Option<&str> {
        self.tracks
            .iter()
            .find_map(|track| track.instrument.failure())
            .or_else(|| self.effects().find_map(|effect| effect.failure()))
    }

    fn effects(&self) -> impl Iterator<Item = &dyn crate::traits::Effect> {
        let tracks = self.tracks.iter().flat_map(|track| track.inserts.iter());
        let buses = self.buses.iter().flat_map(|bus| bus.inserts.iter());

        tracks
            .chain(buses)
            .chain(self.master.inserts.iter())
            .map(|insert| insert.effect.as_ref())
    }

    fn dispatch_events(&mut self, frames: usize, start: u64) {
        for list in &mut self.scratch.event_lists {
            list.clear();
        }

        let end = start + frames as u64;

        while self.cursor < self.events.len() {
            let event = self.events[self.cursor];

            if event.frame >= end {
                break;
            }

            self.cursor += 1;

            if event.frame >= start && !self.shadowed(-1, event.frame) {
                self.push_split_event(event, start);
            }
        }

        for index in 0..self.event_patches.len() {
            loop {
                let next = self.event_patches[index]
                    .events
                    .get(self.event_patches[index].cursor)
                    .copied();

                let Some(event) = next else {
                    break;
                };

                if event.frame >= end {
                    break;
                }

                self.event_patches[index].cursor += 1;

                if event.frame >= start && !self.shadowed(index as isize, event.frame) {
                    self.push_split_event(event, start);
                }
            }
        }
    }

    fn shadowed(&self, source: isize, frame: u64) -> bool {
        self.event_patches.iter().enumerate().any(|(index, patch)| {
            index as isize > source && patch.from <= frame && frame < patch.to
        })
    }

    fn push_split_event(&mut self, event: EngineEvent, start: u64) {
        let offset = (event.frame - start) as usize;
        let (track, kind) = split_event(event.kind);

        self.scratch.event_lists[track as usize].push(SplitEvent {
            frame: offset,
            kind,
        });
    }
}

fn feed_delays(feeds: &[u32], path: u32) -> Vec<(crate::dsp::DelayLine, crate::dsp::DelayLine)> {
    if feeds.iter().all(|&feed| feed == path) {
        return Vec::new();
    }

    feeds
        .iter()
        .map(|&feed| {
            let extra = (path - feed) as usize;
            let mut left = crate::dsp::DelayLine::new(extra + 1);
            let mut right = crate::dsp::DelayLine::new(extra + 1);

            left.set_delay(extra);
            right.set_delay(extra);

            (left, right)
        })
        .collect()
}
