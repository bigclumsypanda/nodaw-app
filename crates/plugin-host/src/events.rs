use clack_host::events::event_types::{
    MidiEvent, NoteExpressionEvent, NoteExpressionType, NoteOffEvent, NoteOnEvent,
};
use clack_host::events::io::{OutputEventBuffer, TryPushError};
use clack_host::events::spaces::CoreEventSpace;
use clack_host::events::Match;
use clack_host::prelude::*;
use nodaw_plugin_ipc::control::{NoteDialect, NotePortInfo};
use nodaw_plugin_ipc::ring::{
    RingEvent, EVENT_MIDI, EVENT_NOTE_EXPRESSION, EVENT_NOTE_OFF, EVENT_NOTE_ON, EVENT_PARAM,
    EXPRESSION_BRIGHTNESS, EXPRESSION_EXPRESSION, EXPRESSION_PAN, EXPRESSION_PRESSURE,
    EXPRESSION_TUNING, EXPRESSION_VIBRATO, EXPRESSION_VOLUME,
};

use crate::param_cookies::ParamCookies;
use crate::realtime::HostCode;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct NoteTarget {
    pub port: u16,
    pub clap_notes: bool,
    pub midi: bool,
}

impl NoteTarget {
    pub fn choose(ports: &[NotePortInfo]) -> Option<Self> {
        ports.iter().enumerate().find_map(|(index, port)| {
            let clap = port.dialects.contains(&NoteDialect::Clap);
            let midi = port
                .dialects
                .iter()
                .any(|dialect| matches!(dialect, NoteDialect::Midi | NoteDialect::MidiMpe));
            let prefers_midi = matches!(
                port.preferred,
                Some(NoteDialect::Midi | NoteDialect::MidiMpe)
            );

            (clap || midi).then_some(Self {
                port: index as u16,
                clap_notes: clap && !(prefers_midi && midi),
                midi,
            })
        })
    }
}

pub fn push_event(
    events: &mut EventBuffer,
    event: &RingEvent,
    frames: usize,
    notes: Option<NoteTarget>,
    cookies: &ParamCookies,
) {
    let time = event.offset.min(frames.saturating_sub(1) as u32);

    match (event.kind, notes) {
        (EVENT_PARAM, _) => events.push(&cookies.event(time, event.param, event.value)),
        (EVENT_NOTE_ON | EVENT_NOTE_OFF, Some(target)) if target.clap_notes => {
            push_clap_note(events, event, time, target.port)
        }
        (EVENT_NOTE_ON | EVENT_NOTE_OFF, Some(target)) => {
            events.push(&MidiEvent::new(time, target.port, midi_note(event)))
        }
        (EVENT_NOTE_EXPRESSION, Some(target)) if target.clap_notes => {
            push_clap_expression(events, event, time, target.port)
        }
        (EVENT_NOTE_EXPRESSION, Some(target))
            if target.midi && event.param == EXPRESSION_PRESSURE && event.key >= 0 =>
        {
            let channel = event.channel.clamp(0, 15) as u8;
            let pressure = (event.value.clamp(0.0, 1.0) * 127.0).round() as u8;

            events.push(&MidiEvent::new(
                time,
                target.port,
                [0xA0 | channel, event.key.clamp(0, 127) as u8, pressure],
            ))
        }
        (EVENT_MIDI, Some(target)) if target.midi => events.push(&MidiEvent::new(
            time,
            target.port,
            [event.midi[0], event.midi[1], event.midi[2]],
        )),
        _ => {}
    }
}

// Matched by hand: clack's `from_raw` leaves out the "expression" type.
fn expression_type(id: u32) -> Option<NoteExpressionType> {
    match id {
        EXPRESSION_VOLUME => Some(NoteExpressionType::Volume),
        EXPRESSION_PAN => Some(NoteExpressionType::Pan),
        EXPRESSION_TUNING => Some(NoteExpressionType::Tuning),
        EXPRESSION_VIBRATO => Some(NoteExpressionType::Vibrato),
        EXPRESSION_EXPRESSION => Some(NoteExpressionType::Expression),
        EXPRESSION_BRIGHTNESS => Some(NoteExpressionType::Brightness),
        EXPRESSION_PRESSURE => Some(NoteExpressionType::Pressure),
        _ => None,
    }
}

fn push_clap_expression(events: &mut EventBuffer, event: &RingEvent, time: u32, port: u16) {
    let Some(kind) = expression_type(event.param) else {
        return;
    };

    events.push(&NoteExpressionEvent::new(
        time,
        address(event, port),
        kind,
        event.value,
    ));
}

fn address(event: &RingEvent, port: u16) -> Pckn {
    let note_id = if event.note_id >= 0 {
        Match::Specific(event.note_id as u32)
    } else {
        Match::All
    };
    let channel = Match::Specific(event.channel.max(0) as u16);
    let key = if event.key >= 0 {
        Match::Specific(event.key as u16)
    } else {
        Match::All
    };

    Pckn::new(port, channel, key, note_id)
}

fn push_clap_note(events: &mut EventBuffer, event: &RingEvent, time: u32, port: u16) {
    let address = address(event, port);

    if event.kind == EVENT_NOTE_ON {
        events.push(&NoteOnEvent::new(time, address, event.value));
    } else {
        events.push(&NoteOffEvent::new(time, address, event.value));
    }
}

fn midi_note(event: &RingEvent) -> [u8; 3] {
    let channel = event.channel.clamp(0, 15) as u8;
    let key = event.key.clamp(0, 127) as u8;
    let velocity = (event.value.clamp(0.0, 1.0) * 127.0).round() as u8;

    if event.kind == EVENT_NOTE_ON {
        [0x90 | channel, key, velocity.max(1)]
    } else {
        [0x80 | channel, key, velocity]
    }
}

pub struct OutputSink<'a> {
    params: &'a mut rtrb::Producer<(u32, f64)>,
}

impl<'a> OutputSink<'a> {
    pub fn new(params: &'a mut rtrb::Producer<(u32, f64)>) -> Self {
        Self { params }
    }
}

impl OutputEventBuffer for OutputSink<'_> {
    fn try_push(&mut self, event: &UnknownEvent) -> Result<(), TryPushError> {
        let _host = HostCode::enter();
        let Some(CoreEventSpace::ParamValue(change)) = event.as_core_event() else {
            return Ok(());
        };
        let Some(id) = change.param_id() else {
            return Ok(());
        };

        self.params
            .push((id.get(), change.value()))
            .map_err(|_| TryPushError::new())
    }
}
