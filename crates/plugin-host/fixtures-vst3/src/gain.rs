use std::cell::Cell;
use std::ffi::c_void;
use std::sync::atomic::{AtomicU64, Ordering};

use vst3::Steinberg::Vst::BusDirections_::{kInput, kOutput};
use vst3::Steinberg::Vst::MediaTypes_::kAudio;
use vst3::Steinberg::Vst::ParameterInfo_::ParameterFlags_::kCanAutomate;
use vst3::Steinberg::Vst::{
    BusDirection, BusInfo, BusInfo_, BusTypes_, IAudioProcessor, IAudioProcessorTrait, IComponent,
    IComponentHandler, IComponentTrait, IEditController, IEditControllerTrait,
    IParamValueQueueTrait, IParameterChangesTrait, IoMode, MediaType, ParamID, ParameterInfo,
    ProcessData, ProcessSetup, RoutingInfo, SpeakerArr, SpeakerArrangement, String128, TChar,
};
use vst3::Steinberg::{
    int32, kInvalidArgument, kNotImplemented, kResultFalse, kResultOk, kResultTrue, tresult,
    uint32, FIDString, FUnknown, IBStream, IBStreamTrait, IPlugView, IPluginBaseTrait, TBool, TUID,
};
use vst3::{Class, ComRef};

use crate::text;
use crate::LEVEL;

pub struct Gain {
    gain: AtomicU64,
    shown: Cell<f64>,
}

impl Class for Gain {
    type Interfaces = (IComponent, IAudioProcessor, IEditController);
}

impl Gain {
    pub fn new() -> Self {
        Self {
            gain: AtomicU64::new(0.5f64.to_bits()),
            shown: Cell::new(0.5),
        }
    }
}

impl IPluginBaseTrait for Gain {
    unsafe fn initialize(&self, _context: *mut FUnknown) -> tresult {
        kResultOk
    }

    unsafe fn terminate(&self) -> tresult {
        kResultOk
    }
}

impl IComponentTrait for Gain {
    unsafe fn getControllerClassId(&self, _class: *mut TUID) -> tresult {
        kResultFalse
    }

    unsafe fn setIoMode(&self, _mode: IoMode) -> tresult {
        kResultOk
    }

    unsafe fn getBusCount(&self, media: MediaType, _direction: BusDirection) -> int32 {
        i32::from(media == kAudio as MediaType)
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
            .filter(|_| index == 0 && media == kAudio as MediaType)
        else {
            return kInvalidArgument;
        };

        bus.mediaType = media;
        bus.direction = direction;
        bus.channelCount = 2;
        text::wide(
            if direction == kInput as BusDirection {
                "Input"
            } else {
                "Output"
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
        let mut bytes = [0u8; 8];
        let mut read = 0;

        if stream.read(bytes.as_mut_ptr() as *mut c_void, 8, &mut read) != kResultOk || read != 8 {
            return kResultFalse;
        }

        self.gain
            .store(f64::from_le_bytes(bytes).to_bits(), Ordering::Relaxed);

        kResultOk
    }

    unsafe fn getState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = ComRef::from_raw(state) else {
            return kInvalidArgument;
        };
        let mut bytes = f64::from_bits(self.gain.load(Ordering::Relaxed)).to_le_bytes();
        let mut written = 0;

        stream.write(bytes.as_mut_ptr() as *mut c_void, 8, &mut written);

        kResultOk
    }
}

impl IAudioProcessorTrait for Gain {
    unsafe fn setBusArrangements(
        &self,
        inputs: *mut SpeakerArrangement,
        count_in: int32,
        outputs: *mut SpeakerArrangement,
        count_out: int32,
    ) -> tresult {
        if count_in == 1
            && count_out == 1
            && *inputs == SpeakerArr::kStereo
            && *outputs == SpeakerArr::kStereo
        {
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
        if index != 0
            || (direction != kInput as BusDirection && direction != kOutput as BusDirection)
        {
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

    unsafe fn setProcessing(&self, _state: TBool) -> tresult {
        kResultOk
    }

    unsafe fn process(&self, data: *mut ProcessData) -> tresult {
        let Some(data) = data.as_mut() else {
            return kInvalidArgument;
        };

        if let Some(changes) = ComRef::from_raw(data.inputParameterChanges) {
            for index in 0..changes.getParameterCount() {
                if let Some(queue) = ComRef::from_raw(changes.getParameterData(index))
                    .filter(|queue| queue.getParameterId() == LEVEL)
                {
                    let (mut offset, mut value) = (0, 0.0);

                    if queue.getPoint(queue.getPointCount() - 1, &mut offset, &mut value)
                        == kResultOk
                    {
                        self.gain.store(value.to_bits(), Ordering::Relaxed);
                    }
                }
            }
        }

        let frames = data.numSamples.max(0) as usize;

        if frames == 0 || data.numInputs < 1 || data.numOutputs < 1 {
            return kResultOk;
        }

        let gain = 2.0 * f64::from_bits(self.gain.load(Ordering::Relaxed)) as f32;
        let (input, output) = (&*data.inputs, &*data.outputs);

        for channel in 0..2 {
            let source = *input.__field0.channelBuffers32.add(channel);
            let target = *output.__field0.channelBuffers32.add(channel);

            for frame in 0..frames {
                *target.add(frame) = gain * *source.add(frame);
            }
        }

        kResultOk
    }

    unsafe fn getTailSamples(&self) -> uint32 {
        0
    }
}

impl IEditControllerTrait for Gain {
    unsafe fn setComponentState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = ComRef::from_raw(state) else {
            return kInvalidArgument;
        };
        let mut bytes = [0u8; 8];
        let mut read = 0;

        if stream.read(bytes.as_mut_ptr() as *mut c_void, 8, &mut read) == kResultOk && read == 8 {
            self.shown.set(f64::from_le_bytes(bytes));
        }

        kResultOk
    }

    unsafe fn setState(&self, _state: *mut IBStream) -> tresult {
        kResultOk
    }

    unsafe fn getState(&self, _state: *mut IBStream) -> tresult {
        kResultOk
    }

    unsafe fn getParameterCount(&self) -> int32 {
        1
    }

    unsafe fn getParameterInfo(&self, index: int32, info: *mut ParameterInfo) -> tresult {
        let Some(info) = info.as_mut().filter(|_| index == 0) else {
            return kInvalidArgument;
        };

        info.id = LEVEL;
        text::wide("Gain", &mut info.title);
        text::wide("Gain", &mut info.shortTitle);
        text::wide("", &mut info.units);
        info.stepCount = 0;
        info.defaultNormalizedValue = 0.5;
        info.unitId = 0;
        info.flags = kCanAutomate;

        kResultOk
    }

    unsafe fn getParamStringByValue(
        &self,
        _id: ParamID,
        value: f64,
        string: *mut String128,
    ) -> tresult {
        match string.as_mut() {
            Some(string) => {
                text::wide(&format!("{:.2}x", 2.0 * value), string);

                kResultOk
            }
            None => kInvalidArgument,
        }
    }

    unsafe fn getParamValueByString(
        &self,
        _id: ParamID,
        _string: *mut TChar,
        _value: *mut f64,
    ) -> tresult {
        kResultFalse
    }

    unsafe fn normalizedParamToPlain(&self, _id: ParamID, value: f64) -> f64 {
        value
    }

    unsafe fn plainParamToNormalized(&self, _id: ParamID, value: f64) -> f64 {
        value
    }

    unsafe fn getParamNormalized(&self, id: ParamID) -> f64 {
        if id == LEVEL {
            self.shown.get()
        } else {
            0.0
        }
    }

    unsafe fn setParamNormalized(&self, id: ParamID, value: f64) -> tresult {
        if id != LEVEL {
            return kInvalidArgument;
        }

        self.shown.set(value);

        kResultOk
    }

    unsafe fn setComponentHandler(&self, _handler: *mut IComponentHandler) -> tresult {
        kResultOk
    }

    unsafe fn createView(&self, _name: FIDString) -> *mut IPlugView {
        std::ptr::null_mut()
    }
}
