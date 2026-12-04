use std::collections::BTreeMap;

use crate::plan::{Articulation, PlanEventKind, RenderPlan};
use crate::traits::SplitEventKind;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ChaseEvent {
    NoteOn {
        track: u16,
        id: u64,
        pitch: u8,
        velocity: u8,
        articulation: Articulation,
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
    Tap {
        track: u16,
        id: u64,
        pitch: u8,
        velocity: u8,
        articulation: Articulation,
    },
}

impl ChaseEvent {
    pub fn split(self) -> (u16, SplitEventKind, Option<SplitEventKind>) {
        match self {
            ChaseEvent::NoteOn {
                track,
                id,
                pitch,
                velocity,
                articulation,
            } => (
                track,
                SplitEventKind::NoteOn {
                    id,
                    pitch,
                    velocity,
                    articulation,
                    glide: false,
                },
                None,
            ),
            ChaseEvent::Control {
                track,
                controller,
                value,
            } => (track, SplitEventKind::Control { controller, value }, None),
            ChaseEvent::PitchBend { track, semitones } => {
                (track, SplitEventKind::PitchBend { semitones }, None)
            }
            ChaseEvent::Midi {
                track,
                status,
                data1,
                data2,
            } => (
                track,
                SplitEventKind::Midi {
                    status,
                    data1,
                    data2,
                },
                None,
            ),
            ChaseEvent::Tap {
                track,
                id,
                pitch,
                velocity,
                articulation,
            } => (
                track,
                SplitEventKind::NoteOn {
                    id,
                    pitch,
                    velocity,
                    articulation,
                    glide: false,
                },
                Some(SplitEventKind::NoteOff { id, pitch }),
            ),
        }
    }
}

type Tap = (u64, u8, u8, Articulation);

const MAX_TAPS: usize = 16;

pub fn chase_events(plan: &RenderPlan, frame: u64) -> Vec<ChaseEvent> {
    let index = crate::engine::plan_track_index(plan);
    let mut notes: BTreeMap<(u16, u64), (u8, u8, Articulation, u64)> = BTreeMap::new();
    let mut controls: BTreeMap<(u16, u8), u8> = BTreeMap::new();
    let mut raw: BTreeMap<(u16, u8, u8), (u8, u8)> = BTreeMap::new();
    let mut bends: BTreeMap<u16, f32> = BTreeMap::new();
    let mut taps: BTreeMap<u16, (u64, Vec<Tap>)> = BTreeMap::new();

    for event in &plan.events {
        if event.frame >= frame {
            break;
        }

        match &event.kind {
            PlanEventKind::NoteOn {
                track,
                id,
                pitch,
                velocity,
                articulation,
                ..
            } => {
                if let Some(&position) = index.get(track.as_str()) {
                    let articulation = articulation
                        .filter(|articulation| !articulation.is_legato())
                        .unwrap_or(Articulation::Normal);

                    notes.insert(
                        (position, *id),
                        (*pitch, *velocity, articulation, event.frame),
                    );
                }
            }
            PlanEventKind::NoteOff { track, id, .. } => {
                if let Some(&position) = index.get(track.as_str()) {
                    if let Some((pitch, velocity, articulation, on)) =
                        notes.remove(&(position, *id))
                    {
                        if event.frame <= on + 1 {
                            let (at, list) = taps.entry(position).or_insert((on, Vec::new()));

                            if *at != on {
                                *at = on;
                                list.clear();
                            }

                            if list.len() < MAX_TAPS {
                                list.push((*id, pitch, velocity, articulation));
                            }
                        }
                    }
                }
            }
            PlanEventKind::Control {
                track,
                controller,
                value,
            } => {
                if let Some(&position) = index.get(track.as_str()) {
                    controls.insert((position, *controller), *value);
                }
            }
            PlanEventKind::PitchBend { track, semitones } => {
                if let Some(&position) = index.get(track.as_str()) {
                    bends.insert(position, *semitones);
                }
            }
            PlanEventKind::Midi {
                track,
                status,
                data1,
                data2,
            } => {
                let kind = status & 0xF0;

                if kind == 0xB0 || kind == 0xC0 {
                    if let Some(&position) = index.get(track.as_str()) {
                        let key = if kind == 0xB0 { *data1 } else { 0 };

                        raw.insert((position, *status, key), (*data1, *data2));
                    }
                }
            }
        }
    }

    let mut chase = Vec::with_capacity(controls.len() + raw.len() + bends.len() + notes.len());

    for ((track, controller), value) in controls {
        chase.push(ChaseEvent::Control {
            track,
            controller,
            value,
        });
    }

    for ((track, status, _), (data1, data2)) in raw {
        chase.push(ChaseEvent::Midi {
            track,
            status,
            data1,
            data2,
        });
    }

    for (track, (_, list)) in taps {
        for (id, pitch, velocity, articulation) in list {
            chase.push(ChaseEvent::Tap {
                track,
                id,
                pitch,
                velocity,
                articulation,
            });
        }
    }

    for (track, semitones) in bends {
        chase.push(ChaseEvent::PitchBend { track, semitones });
    }

    for ((track, id), (pitch, velocity, articulation, on)) in notes {
        let articulation = match articulation {
            Articulation::Reversed {
                layer,
                align_frames,
            } => match u64::from(align_frames).checked_sub(frame - on) {
                Some(left) if left > 0 => Articulation::Reversed {
                    layer,
                    align_frames: left as u32,
                },
                _ => continue,
            },
            articulation => articulation,
        };

        chase.push(ChaseEvent::NoteOn {
            track,
            id,
            pitch,
            velocity,
            articulation,
        });
    }

    chase
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan::PlanEvent;

    #[test]
    fn a_seek_into_a_held_note_replays_its_articulation_switch_first() {
        let mut plan = crate::testing::fixture_plan();
        let track = plan.tracks[0].id.clone();
        let at = |frame: u64, kind: PlanEventKind| PlanEvent { frame, kind };
        let note_on = |id: u64, pitch: u8| PlanEventKind::NoteOn {
            track: track.clone(),
            id,
            pitch,
            velocity: 100,
            articulation: None,
            glide: false,
        };
        let note_off = |id: u64, pitch: u8| PlanEventKind::NoteOff {
            track: track.clone(),
            id,
            pitch,
        };

        plan.events = vec![
            at(10, note_on(900, 24)),
            at(11, note_off(900, 24)),
            at(100, note_on(901, 25)),
            at(
                100,
                PlanEventKind::Midi {
                    track: track.clone(),
                    status: 0xC1,
                    data1: 56,
                    data2: 0,
                },
            ),
            at(
                100,
                PlanEventKind::Control {
                    track: track.clone(),
                    controller: 32,
                    value: 7,
                },
            ),
            at(101, note_off(901, 25)),
            at(120, note_on(1, 60)),
            at(1_000, note_off(1, 60)),
        ];

        let chased = chase_events(&plan, 500);

        assert_eq!(
            chased,
            vec![
                ChaseEvent::Control {
                    track: 0,
                    controller: 32,
                    value: 7
                },
                ChaseEvent::Midi {
                    track: 0,
                    status: 0xC1,
                    data1: 56,
                    data2: 0
                },
                ChaseEvent::Tap {
                    track: 0,
                    id: 901,
                    pitch: 25,
                    velocity: 100,
                    articulation: Articulation::Normal
                },
                ChaseEvent::NoteOn {
                    track: 0,
                    id: 1,
                    pitch: 60,
                    velocity: 100,
                    articulation: Articulation::Normal
                },
            ]
        );
    }

    #[test]
    fn a_chased_reversed_note_keeps_the_end_of_its_sample() {
        let mut plan = crate::testing::fixture_plan();
        let track = plan.tracks[0].id.clone();
        let reversed = Articulation::Reversed {
            layer: 1,
            align_frames: 48_000,
        };

        plan.events = vec![
            PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    track: track.clone(),
                    id: 1,
                    pitch: 60,
                    velocity: 100,
                    articulation: Some(reversed),
                    glide: false,
                },
            },
            PlanEvent {
                frame: 60_000,
                kind: PlanEventKind::NoteOff {
                    track,
                    id: 1,
                    pitch: 60,
                },
            },
        ];

        assert_eq!(
            chase_events(&plan, 24_000),
            vec![ChaseEvent::NoteOn {
                track: 0,
                id: 1,
                pitch: 60,
                velocity: 100,
                articulation: Articulation::Reversed {
                    layer: 1,
                    align_frames: 24_000
                }
            }]
        );
        assert_eq!(chase_events(&plan, 48_000), vec![]);
        assert_eq!(chase_events(&plan, 50_000), vec![]);
    }
}
