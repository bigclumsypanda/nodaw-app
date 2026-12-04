use crate::diagnostics::{DiagnosticKind, Diagnostics};
use crate::dsp::gain_from_db;
use crate::engine::graph::EngineLane;
use crate::engine::spectrum::SpectrumTap;
use crate::engine::track::{
    pan_gains, EngineBus, EngineInsert, EngineMaster, EngineTrack, SidechainTarget, TrackLane,
};
use crate::plan::AutomationTarget;
use crate::traits::SplitEvent;

#[allow(clippy::too_many_arguments)]
// Grid of absolute frames: a value applies at the same frame for any block size, keeping renders bit-identical.
pub const AUTOMATION_CONTROL_FRAMES: u64 = 32;

pub(crate) struct LaneFeed<'a> {
    pub track: u16,
    pub lanes: &'a [EngineLane],
    pub start_frame: u64,
}

impl LaneFeed<'_> {
    fn gain_db(&self, index: usize) -> Option<f32> {
        self.lanes
            .iter()
            .filter(|lane| lane.track == self.track && lane.target == AutomationTarget::GainDb)
            .map(|lane| lane.values[index])
            .find(|value| value.is_finite())
    }

    fn moves_insert(&self, slot: usize) -> bool {
        self.lanes.iter().any(|lane| {
            lane.track == self.track
                && matches!(lane.target, AutomationTarget::Insert { slot: target, .. } if target as usize == slot)
        })
    }

    fn automate_insert(&self, insert: &mut EngineInsert, slot: usize, index: usize) {
        for lane in self.lanes {
            if let (
                true,
                AutomationTarget::Insert {
                    slot: target,
                    param,
                },
            ) = (lane.track == self.track, lane.target)
            {
                let value = lane.values[index];

                if target as usize == slot && value.is_finite() {
                    insert.automate(param, value);
                }
            }
        }
    }

    fn automate_insert_at(&self, insert: &mut EngineInsert, slot: usize, index: usize) {
        for lane in self.lanes {
            if let (
                true,
                AutomationTarget::Insert {
                    slot: target,
                    param,
                },
            ) = (lane.track == self.track, lane.target)
            {
                let value = lane.values[index];

                if target as usize == slot && value.is_finite() {
                    insert.automate_at(param, value, index);
                }
            }
        }
    }

    fn automate_sends(&self, sends: &mut [(usize, crate::dsp::Smoothed)], index: usize) {
        for lane in self.lanes {
            if let (true, AutomationTarget::SendDb { slot }) =
                (lane.track == self.track, lane.target)
            {
                let value = lane.values[index];

                if let (true, Some((_, send))) = (value.is_finite(), sends.get_mut(slot as usize)) {
                    send.set_target(gain_from_db(value), AUTOMATION_CONTROL_FRAMES as u32);
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn render_insert(
    insert: &mut EngineInsert,
    slot: usize,
    input: &[f32],
    output: &mut [f32],
    frames: usize,
    sample_rate: f32,
    feed: Option<&[f32]>,
    lanes: &LaneFeed<'_>,
) {
    if !lanes.moves_insert(slot) {
        insert.render(input, output, frames, sample_rate, feed);

        return;
    }

    if insert.automates_by_events() {
        let first = (AUTOMATION_CONTROL_FRAMES - lanes.start_frame % AUTOMATION_CONTROL_FRAMES)
            % AUTOMATION_CONTROL_FRAMES;

        for position in (first as usize..frames).step_by(AUTOMATION_CONTROL_FRAMES as usize) {
            lanes.automate_insert_at(insert, slot, position);
        }

        insert.render(input, output, frames, sample_rate, feed);

        return;
    }

    let mut position = 0usize;

    while position < frames {
        let absolute = lanes.start_frame + position as u64;
        let to_grid = AUTOMATION_CONTROL_FRAMES - absolute % AUTOMATION_CONTROL_FRAMES;
        let end = frames.min(position + to_grid as usize);

        if absolute.is_multiple_of(AUTOMATION_CONTROL_FRAMES) {
            lanes.automate_insert(insert, slot, position);
        }

        insert.render(
            &input[position * 2..end * 2],
            &mut output[position * 2..end * 2],
            end - position,
            sample_rate,
            feed.map(|feed| &feed[position * 2..end * 2]),
        );
        position = end;
    }
}

#[allow(clippy::too_many_arguments)]
fn render_inserts(
    inserts: &mut [EngineInsert],
    stereo_a: &mut [f32],
    stereo_b: &mut [f32],
    frames: usize,
    sample_rate: f32,
    block: usize,
    track_post: &[f32],
    bus_post: &[f32],
    lanes: &LaneFeed<'_>,
    mut tap: Option<(&mut SpectrumTap, usize)>,
) -> bool {
    let mut current_is_a = true;

    for (slot, insert) in inserts.iter_mut().enumerate() {
        let feed = match insert.sidechain {
            Some(SidechainTarget::Track(source)) => {
                let start = source as usize * block * 2;

                Some(&track_post[start..start + frames * 2])
            }
            Some(SidechainTarget::Bus(source)) => {
                let start = source as usize * block * 2;

                Some(&bus_post[start..start + frames * 2])
            }
            None => None,
        };

        if current_is_a {
            render_insert(
                insert,
                slot,
                stereo_a,
                stereo_b,
                frames,
                sample_rate,
                feed,
                lanes,
            );
        } else {
            render_insert(
                insert,
                slot,
                stereo_b,
                stereo_a,
                frames,
                sample_rate,
                feed,
                lanes,
            );
        }

        if let Some((spectrum, _)) = tap.as_mut().filter(|(_, tapped)| *tapped == slot) {
            let (input, output) = if current_is_a {
                (&*stereo_a, &*stereo_b)
            } else {
                (&*stereo_b, &*stereo_a)
            };

            spectrum.push(input, output, frames);
        }

        current_is_a = !current_is_a;
    }

    current_is_a
}

pub(crate) struct TrackBlock<'a> {
    pub events: &'a [SplitEvent],
    pub auto_gain: &'a [f32],
    pub auto_pan: &'a [f32],
    pub track_post: &'a [f32],
    pub bus_post_prev: &'a [f32],
    pub frames: usize,
    pub block: usize,
    pub sample_rate: f32,
    pub start_frame: u64,
    pub track: u16,
    pub lanes: &'a [EngineLane],
}

pub(crate) fn render_track(
    track: &mut EngineTrack,
    lane: &mut TrackLane,
    input: &TrackBlock<'_>,
    (meter, energy): (&mut f32, &mut f32),
    spectrum: Option<&mut SpectrumTap>,
) {
    let frames = input.frames;

    lane.nonfinite.clear();
    track.instrument.render(
        input.events,
        &mut lane.instrument[..frames * 2],
        input.sample_rate,
    );
    track.declick.process(&mut lane.instrument[..frames * 2]);
    lane.a[..frames * 2].copy_from_slice(&lane.instrument[..frames * 2]);

    let final_is_a = render_inserts(
        &mut track.inserts,
        &mut lane.a,
        &mut lane.b,
        frames,
        input.sample_rate,
        input.block,
        input.track_post,
        input.bus_post_prev,
        &LaneFeed {
            track: input.track,
            lanes: input.lanes,
            start_frame: input.start_frame,
        },
        spectrum.and_then(|tap| {
            let slot = tap.slot_on(input.track as usize)?;

            Some((tap, slot))
        }),
    );

    for index in 0..frames {
        let left = track.compensation_left.write(if final_is_a {
            lane.a[index * 2]
        } else {
            lane.b[index * 2]
        });
        let right = track.compensation_right.write(if final_is_a {
            lane.a[index * 2 + 1]
        } else {
            lane.b[index * 2 + 1]
        });
        let gain = if input.auto_gain[index].is_finite() {
            gain_from_db(input.auto_gain[index])
        } else {
            track.fader.tick()
        } * track.mute_gain.tick();
        let pan = if input.auto_pan[index].is_finite() {
            input.auto_pan[index]
        } else {
            track.pan.tick()
        };
        let (left_gain, right_gain) = pan_gains(pan);
        let mut left = left * gain * left_gain;
        let mut right = right * gain * right_gain;

        if !left.is_finite() || !right.is_finite() {
            lane.report_nonfinite(input.start_frame + index as u64);
            track.instrument.reset();

            for insert in &mut track.inserts {
                insert.reset();
            }

            track.compensation_left.reset();
            track.compensation_right.reset();
            left = 0.0;
            right = 0.0;
        }

        let peak = left.abs().max(right.abs());

        if peak > *meter {
            *meter = peak;
        }

        *energy += (left * left + right * right) * 0.5;
        lane.post[index * 2] = left;
        lane.post[index * 2 + 1] = right;
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn accumulate_track(
    track: &mut EngineTrack,
    track_index: u16,
    lane: &TrackLane,
    (lanes, start_frame): (&[EngineLane], u64),
    frames: usize,
    block: usize,
    sums: &mut MixSums<'_>,
    track_post: &mut [f32],
    diagnostics: &mut Diagnostics,
) {
    for &frame in &lane.nonfinite {
        diagnostics.push(frame, DiagnosticKind::NonFinite, Some(track_index));
    }

    let post = track_index as usize * block * 2;
    let bus = track.bus;

    track_post[post..post + frames * 2].copy_from_slice(&lane.post[..frames * 2]);

    let feed = LaneFeed {
        track: track_index,
        lanes,
        start_frame,
    };

    for index in 0..frames {
        if (start_frame + index as u64).is_multiple_of(AUTOMATION_CONTROL_FRAMES) {
            feed.automate_sends(&mut track.sends, index);
        }

        let post = (lane.post[index * 2], lane.post[index * 2 + 1]);
        let (left, right) = delayed(&mut track.feed_delays, 0, post);

        if bus != usize::MAX {
            sums.bus_left[bus * block + index] += left;
            sums.bus_right[bus * block + index] += right;
        } else {
            sums.master_left[index] += left;
            sums.master_right[index] += right;
        }

        for (send, (send_bus, send_gain)) in track.sends.iter_mut().enumerate() {
            let gain = send_gain.tick();
            let (left, right) = delayed(&mut track.feed_delays, send + 1, post);

            sums.bus_left[*send_bus * block + index] += left * gain;
            sums.bus_right[*send_bus * block + index] += right * gain;
        }
    }
}

fn delayed(
    delays: &mut [(crate::dsp::DelayLine, crate::dsp::DelayLine)],
    at: usize,
    (left, right): (f32, f32),
) -> (f32, f32) {
    match delays.get_mut(at) {
        Some((delay_left, delay_right)) => (delay_left.write(left), delay_right.write(right)),
        None => (left, right),
    }
}

pub(crate) struct MixSums<'a> {
    pub bus_left: &'a mut [f32],
    pub bus_right: &'a mut [f32],
    pub master_left: &'a mut [f32],
    pub master_right: &'a mut [f32],
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn mix_buses(
    buses: &mut [EngineBus],
    bus_order: &[usize],
    frames: usize,
    block: usize,
    stereo_a: &mut [f32],
    stereo_b: &mut [f32],
    bus_left: &mut [f32],
    bus_right: &mut [f32],
    master_left: &mut [f32],
    master_right: &mut [f32],
    track_post: &[f32],
    bus_post: &mut [f32],
    bus_post_prev: &mut [f32],
    sample_rate: f32,
    (lanes, start_frame, track_count): (&[EngineLane], u64, usize),
) {
    for &bus_index in bus_order {
        let feed = LaneFeed {
            track: (track_count + bus_index) as u16,
            lanes,
            start_frame,
        };

        for index in 0..frames {
            stereo_a[index * 2] = bus_left[bus_index * block + index];
            stereo_a[index * 2 + 1] = bus_right[bus_index * block + index];
        }

        let final_is_a = render_inserts(
            &mut buses[bus_index].inserts,
            stereo_a,
            stereo_b,
            frames,
            sample_rate,
            block,
            track_post,
            bus_post_prev,
            &feed,
            None,
        );
        let bus = &mut buses[bus_index];
        let output = bus.output;
        let pan = bus.pan;
        let mute = bus.mute;
        let post = bus_index * block * 2;

        for index in 0..frames {
            let planned = bus.gain.tick();
            let gain = if mute {
                0.0
            } else {
                feed.gain_db(index).map(gain_from_db).unwrap_or(planned)
            };
            let (left_gain, right_gain) = pan_gains(pan);
            let source = if final_is_a { &*stereo_a } else { &*stereo_b };
            let left = source[index * 2] * gain * left_gain;
            let right = source[index * 2 + 1] * gain * right_gain;
            let destination = bus.output.map(|parent| parent * block + index);

            bus_post[post + index * 2] = left;
            bus_post[post + index * 2 + 1] = right;

            match (output, destination) {
                (None, _) => {
                    master_left[index] += left;
                    master_right[index] += right;
                }
                (Some(_), Some(offset)) => {
                    bus_left[offset] += left;
                    bus_right[offset] += right;
                }
                _ => {}
            }
        }
    }

    bus_post_prev.copy_from_slice(bus_post);
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn finish_master(
    master: &mut EngineMaster,
    meters: &mut [f32],
    energy_left: &mut f32,
    energy_right: &mut f32,
    track_count: usize,
    out: &mut [f32],
    frames: usize,
    stereo_a: &mut [f32],
    stereo_b: &mut [f32],
    master_left: &[f32],
    master_right: &[f32],
    track_post: &[f32],
    bus_post: &[f32],
    block: usize,
    feed: &LaneFeed<'_>,
) {
    for index in 0..frames {
        stereo_a[index * 2] = master_left[index];
        stereo_a[index * 2 + 1] = master_right[index];
    }

    let final_is_a = render_inserts(
        &mut master.inserts,
        stereo_a,
        stereo_b,
        frames,
        48_000.0,
        block,
        track_post,
        bus_post,
        feed,
        None,
    );
    let master_index = track_count;
    let source = if final_is_a { stereo_a } else { stereo_b };

    for index in 0..frames {
        let planned = master.gain.tick();
        let gain = feed.gain_db(index).map(gain_from_db).unwrap_or(planned);
        let left = source[index * 2] * gain;
        let right = source[index * 2 + 1] * gain;

        out[index * 2] = left;
        out[index * 2 + 1] = right;

        if left.abs() > meters[master_index] {
            meters[master_index] = left.abs();
        }

        if right.abs() > meters[master_index + 1] {
            meters[master_index + 1] = right.abs();
        }

        *energy_left += left * left;
        *energy_right += right * right;
    }
}
