use std::cell::{Cell, RefCell};
use std::ffi::{c_void, CStr};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

use vst3::Steinberg::Vst::BusDirections_::{kInput, kOutput};
use vst3::Steinberg::Vst::Event_::EventTypes_::{
    kNoteExpressionValueEvent, kNoteOffEvent, kNoteOnEvent, kPolyPressureEvent,
};
use vst3::Steinberg::Vst::MediaTypes_::{kAudio, kEvent};
use vst3::Steinberg::Vst::{
    BusDirection, BusInfo, BusInfo_, BusTypes_, Event, IAttributeListTrait, IAudioProcessor,
    IAudioProcessorTrait, IComponent, IComponentTrait, IConnectionPoint, IConnectionPointTrait,
    IEventListTrait, IHostApplication, IHostApplicationTrait, IMessage, IMessageTrait,
    IParamValueQueueTrait, IParameterChangesTrait, IoMode, MediaType, ProcessData, ProcessSetup,
    RoutingInfo, SpeakerArr, SpeakerArrangement,
};
use vst3::Steinberg::{
    int32, kInvalidArgument, kNotImplemented, kResultFalse, kResultOk, kResultTrue, tresult,
    uint32, FUnknown, IBStream, IBStreamTrait, IPluginBaseTrait, TBool, TUID,
};
use vst3::{Class, ComPtr, ComRef, Interface};

use crate::text;
use crate::{LEVEL, MODE, MODE_STEPS, PROGRAM, PROGRAMS, TONE_CONTROLLER_CLASS};

pub(crate) const DEFAULT_LEVEL: f64 = 0.5;
pub(crate) const MODE_MESSAGE: &CStr = c"nodaw.mode";
pub(crate) const MODE_ATTRIBUTE: &CStr = c"mode";
pub(crate) const KEYSWITCH_SUSTAIN: i16 = 24;
pub(crate) const KEYSWITCH_PALM_MUTE: i16 = 25;
const PALM_MUTE_GAIN: f32 = 0.25;

pub struct ToneComponent {
    level: AtomicU64,
    mode: AtomicU32,
    held: RefCell<[f32; 128]>,
    notes: RefCell<[(i32, f32); 128]>,
    position: Cell<u64>,
    palm_mute: Cell<bool>,
    host: RefCell<Option<ComPtr<IHostApplication>>>,
    peer: RefCell<Option<ComPtr<IConnectionPoint>>>,
}

impl Class for ToneComponent {
    type Interfaces = (IComponent, IAudioProcessor, IConnectionPoint);
}

impl ToneComponent {
    pub fn new() -> Self {
        Self {
            level: AtomicU64::new(DEFAULT_LEVEL.to_bits()),
            mode: AtomicU32::new(0),
            held: RefCell::new([0.0; 128]),
            notes: RefCell::new([(-1, 1.0); 128]),
            position: Cell::new(0),
            palm_mute: Cell::new(false),
            host: RefCell::new(None),
            peer: RefCell::new(None),
        }
    }

    fn level(&self) -> f64 {
        f64::from_bits(self.level.load(Ordering::Relaxed))
    }

    unsafe fn send_mode(&self) {
        let (Some(host), Some(peer)) = (self.host.borrow().clone(), self.peer.borrow().clone())
        else {
            return;
        };
        let mut class = IMessage::IID;
        let mut interface = IMessage::IID;
        let mut object: *mut c_void = std::ptr::null_mut();

        if host.createInstance(
            &mut class as *mut _ as *mut TUID,
            &mut interface as *mut _ as *mut TUID,
            &mut object,
        ) != kResultOk
        {
            return;
        }

        let Some(message) = ComPtr::from_raw(object as *mut IMessage) else {
            return;
        };

        message.setMessageID(MODE_MESSAGE.as_ptr());

        if let Some(attributes) = ComRef::from_raw(message.getAttributes()) {
            attributes.setInt(
                MODE_ATTRIBUTE.as_ptr(),
                i64::from(self.mode.load(Ordering::Relaxed)),
            );
        }

        peer.notify(message.as_ptr());
    }
}

impl IPluginBaseTrait for ToneComponent {
    unsafe fn initialize(&self, context: *mut FUnknown) -> tresult {
        *self.host.borrow_mut() =
            ComRef::from_raw(context).and_then(|context| context.cast::<IHostApplication>());

        kResultOk
    }

    unsafe fn terminate(&self) -> tresult {
        *self.host.borrow_mut() = None;

        kResultOk
    }
}

impl IComponentTrait for ToneComponent {
    unsafe fn getControllerClassId(&self, class: *mut TUID) -> tresult {
        *class = TONE_CONTROLLER_CLASS;

        kResultOk
    }

    unsafe fn setIoMode(&self, _mode: IoMode) -> tresult {
        kResultOk
    }

    unsafe fn getBusCount(&self, media: MediaType, direction: BusDirection) -> int32 {
        match (media as u32, direction as u32) {
            (m, d) if m == kAudio as u32 && d == kOutput as u32 => 1,
            (m, d) if m == kEvent as u32 && d == kInput as u32 => 1,
            _ => 0,
        }
    }

    unsafe fn getBusInfo(
        &self,
        media: MediaType,
        direction: BusDirection,
        index: int32,
        bus: *mut BusInfo,
    ) -> tresult {
        let Some(bus) = bus
            .as_mut()
            .filter(|_| index == 0 && self.getBusCount(media, direction) == 1)
        else {
            return kInvalidArgument;
        };

        bus.mediaType = media;
        bus.direction = direction;
        bus.channelCount = if media == kAudio as MediaType { 2 } else { 16 };
        text::wide(
            if media == kAudio as MediaType {
                "Output"
            } else {
                "MIDI In"
            },
            &mut bus.name,
        );
        bus.busType = BusTypes_::kMain as i32;
        bus.flags = BusInfo_::BusFlags_::kDefaultActive as u32;

        kResultOk
    }

    unsafe fn getRoutingInfo(
        &self,
        _input: *mut RoutingInfo,
        _output: *mut RoutingInfo,
    ) -> tresult {
        kNotImplemented
    }

    unsafe fn activateBus(
        &self,
        _media: MediaType,
        _direction: BusDirection,
        _index: int32,
        _state: TBool,
    ) -> tresult {
        kResultOk
    }

    unsafe fn setActive(&self, _state: TBool) -> tresult {
        kResultOk
    }

    unsafe fn setState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = ComRef::from_raw(state) else {
            return kInvalidArgument;
        };
        let mut bytes = [0u8; 12];
        let mut read = 0;

        if stream.read(bytes.as_mut_ptr() as *mut c_void, 12, &mut read) != kResultOk || read != 12
        {
            return kResultFalse;
        }

        let level = f64::from_le_bytes(bytes[..8].try_into().unwrap_or_default());
        let mode = u32::from_le_bytes(bytes[8..].try_into().unwrap_or_default());

        self.level.store(level.to_bits(), Ordering::Relaxed);
        self.mode.store(mode, Ordering::Relaxed);
        self.send_mode();

        kResultOk
    }

    unsafe fn getState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = ComRef::from_raw(state) else {
            return kInvalidArgument;
        };
        let mut bytes = self.level().to_le_bytes().to_vec();

        bytes.extend_from_slice(&self.mode.load(Ordering::Relaxed).to_le_bytes());

        let mut written = 0;

        stream.write(
            bytes.as_mut_ptr() as *mut c_void,
            bytes.len() as int32,
            &mut written,
        );

        kResultOk
    }
}

impl IAudioProcessorTrait for ToneComponent {
    unsafe fn setBusArrangements(
        &self,
        _inputs: *mut SpeakerArrangement,
        inputs: int32,
        outputs: *mut SpeakerArrangement,
        count: int32,
    ) -> tresult {
        if inputs == 0 && count == 1 && *outputs == SpeakerArr::kStereo {
            kResultTrue
        } else {
            kResultFalse
        }
    }

    unsafe fn getBusArrangement(
        &self,
        direction: BusDirection,
        index: int32,
        arrangement: *mut SpeakerArrangement,
    ) -> tresult {
        if direction != kOutput as BusDirection || index != 0 {
            return kInvalidArgument;
        }

        *arrangement = SpeakerArr::kStereo;

        kResultOk
    }

    unsafe fn canProcessSampleSize(&self, size: int32) -> tresult {
        if size == 0 {
            kResultTrue
        } else {
            kResultFalse
        }
    }

    unsafe fn getLatencySamples(&self) -> uint32 {
        0
    }

    unsafe fn setupProcessing(&self, _setup: *mut ProcessSetup) -> tresult {
        kResultOk
    }

    unsafe fn setProcessing(&self, state: TBool) -> tresult {
        if state == 0 {
            *self.held.borrow_mut() = [0.0; 128];
        }

        kResultOk
    }

    unsafe fn process(&self, data: *mut ProcessData) -> tresult {
        let Some(data) = data.as_mut() else {
            return kInvalidArgument;
        };

        self.read_params(data);

        let frames = data.numSamples.max(0) as usize;

        if frames == 0 || data.numOutputs < 1 {
            return kResultOk;
        }

        let output = &*data.outputs;
        let channels = std::slice::from_raw_parts(
            output.__field0.channelBuffers32,
            output.numChannels as usize,
        );
        let mut events: Vec<Event> = Vec::new();

        if let Some(list) = ComRef::from_raw(data.inputEvents) {
            for index in 0..list.getEventCount() {
                let mut event: Event = std::mem::zeroed();

                if list.getEvent(index, &mut event) == kResultOk {
                    events.push(event);
                }
            }
        }

        events.sort_by_key(|event| event.sampleOffset);

        let mut next = 0;
        let level = self.level() as f32;
        let start = self.position.get();

        for frame in 0..frames {
            while let Some(event) = events
                .get(next)
                .filter(|event| event.sampleOffset as usize <= frame)
            {
                self.apply(event);
                next += 1;
            }

            let notes = self.notes.borrow();
            let sum: f32 = self
                .held
                .borrow()
                .iter()
                .zip(notes.iter())
                .map(|(velocity, (_, gain))| velocity * gain)
                .sum();
            let sign = if (start + frame as u64).is_multiple_of(2) {
                1.0
            } else {
                -1.0
            };

            for channel in channels {
                *channel.add(frame) = sign * level * sum;
            }
        }

        self.position.set(start + frames as u64);

        kResultOk
    }

    unsafe fn getTailSamples(&self) -> uint32 {
        0
    }
}

impl ToneComponent {
    unsafe fn apply(&self, event: &Event) {
        let mut held = self.held.borrow_mut();
        let mut notes = self.notes.borrow_mut();

        let kind = u32::from(event.r#type);

        if kind == kNoteOnEvent as u32 {
            let note = event.__field0.noteOn;

            match note.pitch {
                KEYSWITCH_SUSTAIN => self.palm_mute.set(false),
                KEYSWITCH_PALM_MUTE => self.palm_mute.set(true),
                _ => {
                    let gain = if self.palm_mute.get() || note.channel > 0 {
                        PALM_MUTE_GAIN
                    } else {
                        1.0
                    };

                    held[(note.pitch & 0x7F) as usize] = note.velocity * gain;
                    notes[(note.pitch & 0x7F) as usize] = (note.noteId, 1.0);
                }
            }
        } else if kind == kNoteOffEvent as u32 {
            held[(event.__field0.noteOff.pitch & 0x7F) as usize] = 0.0;
        } else if kind == kNoteExpressionValueEvent as u32 {
            let expression = event.__field0.noteExpressionValue;

            if expression.typeId == 0 {
                for note in notes.iter_mut().filter(|(id, _)| *id == expression.noteId) {
                    note.1 = 4.0 * expression.value as f32;
                }
            }
        } else if kind == kPolyPressureEvent as u32 {
            let pressure = event.__field0.polyPressure;

            notes[(pressure.pitch & 0x7F) as usize].1 = pressure.pressure;
        }
    }

    unsafe fn read_params(&self, data: &ProcessData) {
        let Some(changes) = ComRef::from_raw(data.inputParameterChanges) else {
            return;
        };

        for index in 0..changes.getParameterCount() {
            let Some(queue) = ComRef::from_raw(changes.getParameterData(index)) else {
                continue;
            };
            let mut offset = 0;
            let mut value = 0.0;

            if queue.getPoint(queue.getPointCount() - 1, &mut offset, &mut value) != kResultOk {
                continue;
            }

            match queue.getParameterId() {
                LEVEL => self.level.store(value.to_bits(), Ordering::Relaxed),
                MODE => self.mode.store(
                    (value * f64::from(MODE_STEPS)).round() as u32,
                    Ordering::Relaxed,
                ),
                PROGRAM => {
                    let (_, level) = PROGRAMS[usize::from(value >= 0.5)];

                    self.level.store(level.to_bits(), Ordering::Relaxed);

                    if let Some(output) = ComRef::from_raw(data.outputParameterChanges) {
                        let id = LEVEL;
                        let mut slot = 0;

                        if let Some(queue) =
                            ComRef::from_raw(output.addParameterData(&id, &mut slot))
                        {
                            queue.addPoint(0, level, &mut slot);
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

impl IConnectionPointTrait for ToneComponent {
    unsafe fn connect(&self, other: *mut IConnectionPoint) -> tresult {
        *self.peer.borrow_mut() = ComRef::from_raw(other).map(|other| other.to_com_ptr());

        kResultOk
    }

    unsafe fn disconnect(&self, _other: *mut IConnectionPoint) -> tresult {
        *self.peer.borrow_mut() = None;

        kResultOk
    }

    unsafe fn notify(&self, _message: *mut IMessage) -> tresult {
        kResultOk
    }
}
