pub const EVENT_NOTE_ON: u32 = 1;
pub const EVENT_NOTE_OFF: u32 = 2;
pub const EVENT_PARAM: u32 = 3;
pub const EVENT_MIDI: u32 = 4;
pub const EVENT_NOTE_EXPRESSION: u32 = 5;

// CLAP ranges: volume linear amplitude 0..4 (1 = unchanged), pan 0..1 (0.5 center), tuning ±120 semitones, rest 0..1.
pub const EXPRESSION_VOLUME: u32 = 0;
pub const EXPRESSION_PAN: u32 = 1;
pub const EXPRESSION_TUNING: u32 = 2;
pub const EXPRESSION_VIBRATO: u32 = 3;
pub const EXPRESSION_EXPRESSION: u32 = 4;
pub const EXPRESSION_BRIGHTNESS: u32 = 5;
pub const EXPRESSION_PRESSURE: u32 = 6;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RingEvent {
    pub offset: u32,
    pub kind: u32,
    pub note_id: i32,
    pub key: i16,
    pub channel: i16,
    pub value: f64,
    pub param: u32,
    pub midi: [u8; 4],
}

impl RingEvent {
    pub fn note_on(offset: u32, note_id: i32, key: i16, velocity: f64) -> Self {
        Self {
            offset,
            kind: EVENT_NOTE_ON,
            note_id,
            key,
            value: velocity,
            ..Self::default()
        }
    }

    pub fn note_off(offset: u32, note_id: i32, key: i16) -> Self {
        Self {
            offset,
            kind: EVENT_NOTE_OFF,
            note_id,
            key,
            ..Self::default()
        }
    }

    pub fn param(offset: u32, param: u32, value: f64) -> Self {
        Self {
            offset,
            kind: EVENT_PARAM,
            note_id: -1,
            key: -1,
            channel: -1,
            value,
            param,
            midi: [0; 4],
        }
    }

    pub fn note_expression(
        offset: u32,
        note_id: i32,
        key: i16,
        expression: u32,
        value: f64,
    ) -> Self {
        Self {
            offset,
            kind: EVENT_NOTE_EXPRESSION,
            note_id,
            key,
            value,
            param: expression,
            ..Self::default()
        }
    }

    pub fn midi(offset: u32, bytes: [u8; 3]) -> Self {
        Self {
            offset,
            kind: EVENT_MIDI,
            note_id: -1,
            key: -1,
            channel: -1,
            midi: [bytes[0], bytes[1], bytes[2], 0],
            ..Self::default()
        }
    }
}
