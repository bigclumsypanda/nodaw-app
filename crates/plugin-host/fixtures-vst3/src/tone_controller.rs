use std::cell::RefCell;
use std::ffi::{c_void, CStr};

use vst3::Steinberg::Vst::ParameterInfo_::ParameterFlags_::{
    kCanAutomate, kIsList, kIsProgramChange,
};
use vst3::Steinberg::Vst::{
    BusDirection, CtrlNumber, IAttributeList, IAttributeListTrait, IComponentHandler,
    IConnectionPoint, IConnectionPointTrait, IEditController, IEditControllerTrait,
    IKeyswitchController, IKeyswitchControllerTrait, IMessage, IMessageTrait, IMidiMapping,
    IMidiMappingTrait, INoteExpressionController, INoteExpressionControllerTrait, IUnitInfo,
    IUnitInfoTrait, KeyswitchInfo, MediaType, NoteExpressionTypeID, NoteExpressionTypeInfo,
    NoteExpressionValue, ParamID, ParameterInfo, ProgramListInfo, String128, TChar, UnitInfo,
};
use vst3::Steinberg::{
    int16, int32, kInvalidArgument, kResultFalse, kResultOk, kResultTrue, tresult, FIDString,
    FUnknown, IBStream, IBStreamTrait, IPlugView, IPluginBaseTrait,
};
use vst3::{Class, ComPtr, ComRef};

use crate::text;
use crate::tone::{
    DEFAULT_LEVEL, KEYSWITCH_PALM_MUTE, KEYSWITCH_SUSTAIN, MODE_ATTRIBUTE, MODE_MESSAGE,
};
use crate::{LEVEL, MODE, MODE_STEPS, PROGRAM, PROGRAMS, PROGRAM_LIST, ZOOM};

pub struct ToneController {
    values: RefCell<[f64; 4]>,
    handler: RefCell<Option<ComPtr<IComponentHandler>>>,
}

impl Class for ToneController {
    type Interfaces = (
        IEditController,
        IConnectionPoint,
        IMidiMapping,
        IUnitInfo,
        INoteExpressionController,
        IKeyswitchController,
    );
}

impl ToneController {
    pub fn new() -> Self {
        Self {
            values: RefCell::new([DEFAULT_LEVEL, 0.0, 0.0, 0.25]),
            handler: RefCell::new(None),
        }
    }
}

const PARAMS: [(ParamID, &str, int32, f64, i32); 4] = [
    (LEVEL, "Level", 0, DEFAULT_LEVEL, kCanAutomate),
    (MODE, "Mode", MODE_STEPS, 0.0, (kCanAutomate | kIsList)),
    (
        PROGRAM,
        "Program",
        1,
        0.0,
        (kCanAutomate | kIsList | kIsProgramChange),
    ),
    (ZOOM, "Zoom", 0, 0.25, 0),
];
const MODES: [&str; 4] = ["Sine", "Square", "Saw", "Noise"];

impl IPluginBaseTrait for ToneController {
    unsafe fn initialize(&self, _context: *mut FUnknown) -> tresult {
        kResultOk
    }

    unsafe fn terminate(&self) -> tresult {
        *self.handler.borrow_mut() = None;

        kResultOk
    }
}

impl IEditControllerTrait for ToneController {
    unsafe fn setComponentState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = ComRef::from_raw(state) else {
            return kInvalidArgument;
        };
        let mut bytes = [0u8; 8];
        let mut read = 0;

        if stream.read(bytes.as_mut_ptr() as *mut c_void, 8, &mut read) == kResultOk && read == 8 {
            self.values.borrow_mut()[0] = f64::from_le_bytes(bytes);
        }

        kResultOk
    }

    unsafe fn setState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = ComRef::from_raw(state) else {
            return kInvalidArgument;
        };
        let mut bytes = [0u8; 12];
        let mut read = 0;

        if stream.read(bytes.as_mut_ptr() as *mut c_void, 12, &mut read) != kResultOk
            || read != 12
            || &bytes[..4] != b"ZOOM"
        {
            return kResultFalse;
        }

        self.values.borrow_mut()[3] = f64::from_le_bytes(bytes[4..].try_into().unwrap_or_default());

        kResultOk
    }

    unsafe fn getState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = ComRef::from_raw(state) else {
            return kInvalidArgument;
        };
        let mut bytes = b"ZOOM".to_vec();

        bytes.extend_from_slice(&self.values.borrow()[3].to_le_bytes());

        let mut written = 0;

        stream.write(
            bytes.as_mut_ptr() as *mut c_void,
            bytes.len() as int32,
            &mut written,
        );

        kResultOk
    }

    unsafe fn getParameterCount(&self) -> int32 {
        PARAMS.len() as int32
    }

    unsafe fn getParameterInfo(&self, index: int32, info: *mut ParameterInfo) -> tresult {
        let (Some((id, title, steps, default, flags)), Some(info)) =
            (PARAMS.get(index as usize), info.as_mut())
        else {
            return kInvalidArgument;
        };

        info.id = *id;
        text::wide(title, &mut info.title);
        text::wide(title, &mut info.shortTitle);
        text::wide("", &mut info.units);
        info.stepCount = *steps;
        info.defaultNormalizedValue = *default;
        info.unitId = 0;
        info.flags = *flags;

        kResultOk
    }

    unsafe fn getParamStringByValue(
        &self,
        id: ParamID,
        value: f64,
        string: *mut String128,
    ) -> tresult {
        let Some(string) = string.as_mut() else {
            return kInvalidArgument;
        };
        let display = match id {
            MODE => {
                MODES[(value * f64::from(MODE_STEPS)).round().clamp(0.0, 3.0) as usize].to_string()
            }
            PROGRAM => PROGRAMS[usize::from(value >= 0.5)].0.to_string(),
            _ => format!("{value:.2}"),
        };

        text::wide(&display, string);

        kResultOk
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
        self.values
            .borrow()
            .get(id.wrapping_sub(1) as usize)
            .copied()
            .unwrap_or(0.0)
    }

    unsafe fn setParamNormalized(&self, id: ParamID, value: f64) -> tresult {
        match self
            .values
            .borrow_mut()
            .get_mut(id.wrapping_sub(1) as usize)
        {
            Some(slot) => {
                *slot = value;

                kResultOk
            }
            None => kInvalidArgument,
        }
    }

    unsafe fn setComponentHandler(&self, handler: *mut IComponentHandler) -> tresult {
        *self.handler.borrow_mut() = ComRef::from_raw(handler).map(|handler| handler.to_com_ptr());

        kResultOk
    }

    unsafe fn createView(&self, _name: FIDString) -> *mut IPlugView {
        std::ptr::null_mut()
    }
}

impl IConnectionPointTrait for ToneController {
    unsafe fn connect(&self, _other: *mut IConnectionPoint) -> tresult {
        kResultOk
    }

    unsafe fn disconnect(&self, _other: *mut IConnectionPoint) -> tresult {
        kResultOk
    }

    unsafe fn notify(&self, message: *mut IMessage) -> tresult {
        let Some(message) = ComRef::from_raw(message) else {
            return kInvalidArgument;
        };
        let id = message.getMessageID();

        if id.is_null() || CStr::from_ptr(id) != MODE_MESSAGE {
            return kResultFalse;
        }

        let Some(attributes) = ComRef::<IAttributeList>::from_raw(message.getAttributes()) else {
            return kResultFalse;
        };
        let mut mode = 0;

        if attributes.getInt(MODE_ATTRIBUTE.as_ptr(), &mut mode) == kResultOk {
            self.values.borrow_mut()[1] = mode as f64 / f64::from(MODE_STEPS);
        }

        kResultOk
    }
}

impl IMidiMappingTrait for ToneController {
    unsafe fn getMidiControllerAssignment(
        &self,
        bus: int32,
        _channel: i16,
        controller: CtrlNumber,
        id: *mut ParamID,
    ) -> tresult {
        if bus != 0 || controller != 7 {
            return kResultFalse;
        }

        *id = LEVEL;

        kResultTrue
    }
}

impl INoteExpressionControllerTrait for ToneController {
    unsafe fn getNoteExpressionCount(&self, bus: int32, _channel: int16) -> int32 {
        i32::from(bus == 0)
    }

    unsafe fn getNoteExpressionInfo(
        &self,
        bus: int32,
        _channel: int16,
        index: int32,
        info: *mut NoteExpressionTypeInfo,
    ) -> tresult {
        let Some(info) = info.as_mut().filter(|_| bus == 0 && index == 0) else {
            return kInvalidArgument;
        };

        *info = std::mem::zeroed();
        info.typeId = 0;
        info.valueDesc.defaultValue = 0.25;
        info.valueDesc.maximum = 1.0;
        text::wide("Volume", &mut info.title);

        kResultOk
    }

    unsafe fn getNoteExpressionStringByValue(
        &self,
        _bus: int32,
        _channel: int16,
        _id: NoteExpressionTypeID,
        _value: NoteExpressionValue,
        _string: *mut String128,
    ) -> tresult {
        kResultFalse
    }

    unsafe fn getNoteExpressionValueByString(
        &self,
        _bus: int32,
        _channel: int16,
        _id: NoteExpressionTypeID,
        _string: *const TChar,
        _value: *mut NoteExpressionValue,
    ) -> tresult {
        kResultFalse
    }
}

const KEYSWITCHES: [(i16, &str, &str); 2] = [
    (KEYSWITCH_SUSTAIN, "Sustain", "Sus"),
    (KEYSWITCH_PALM_MUTE, "Palm Mute", "PM"),
];

impl IKeyswitchControllerTrait for ToneController {
    unsafe fn getKeyswitchCount(&self, bus: int32, _channel: int16) -> int32 {
        if bus == 0 {
            KEYSWITCHES.len() as int32
        } else {
            0
        }
    }

    unsafe fn getKeyswitchInfo(
        &self,
        bus: int32,
        _channel: int16,
        index: int32,
        info: *mut KeyswitchInfo,
    ) -> tresult {
        let (Some((key, title, short)), Some(info)) = (
            KEYSWITCHES.get(index as usize).filter(|_| bus == 0),
            info.as_mut(),
        ) else {
            return kInvalidArgument;
        };

        *info = std::mem::zeroed();
        info.typeId = 0;
        text::wide(title, &mut info.title);
        text::wide(short, &mut info.shortTitle);
        info.keyswitchMin = i32::from(*key);
        info.keyswitchMax = i32::from(*key);
        info.keyRemapped = -1;

        kResultOk
    }
}

impl IUnitInfoTrait for ToneController {
    unsafe fn getUnitCount(&self) -> int32 {
        1
    }

    unsafe fn getUnitInfo(&self, index: int32, info: *mut UnitInfo) -> tresult {
        let Some(info) = info.as_mut().filter(|_| index == 0) else {
            return kInvalidArgument;
        };

        info.id = 0;
        info.parentUnitId = -1;
        text::wide("Root", &mut info.name);
        info.programListId = PROGRAM_LIST;

        kResultOk
    }

    unsafe fn getProgramListCount(&self) -> int32 {
        1
    }

    unsafe fn getProgramListInfo(&self, index: int32, info: *mut ProgramListInfo) -> tresult {
        let Some(info) = info.as_mut().filter(|_| index == 0) else {
            return kInvalidArgument;
        };

        info.id = PROGRAM_LIST;
        text::wide("Factory", &mut info.name);
        info.programCount = PROGRAMS.len() as int32;

        kResultOk
    }

    unsafe fn getProgramName(&self, list: i32, index: int32, name: *mut String128) -> tresult {
        match (PROGRAMS.get(index as usize), name.as_mut()) {
            (Some((program, _)), Some(name)) if list == PROGRAM_LIST => {
                text::wide(program, name);

                kResultOk
            }
            _ => kInvalidArgument,
        }
    }

    unsafe fn getProgramInfo(
        &self,
        _list: i32,
        _index: int32,
        _attribute: FIDString,
        _value: *mut String128,
    ) -> tresult {
        kResultFalse
    }

    unsafe fn hasProgramPitchNames(&self, _list: i32, _index: int32) -> tresult {
        kResultFalse
    }

    unsafe fn getProgramPitchName(
        &self,
        _list: i32,
        _index: int32,
        _pitch: i16,
        _name: *mut String128,
    ) -> tresult {
        kResultFalse
    }

    unsafe fn getSelectedUnit(&self) -> i32 {
        0
    }

    unsafe fn selectUnit(&self, _unit: i32) -> tresult {
        kResultFalse
    }

    unsafe fn getUnitByBus(
        &self,
        _media: MediaType,
        _direction: BusDirection,
        _bus: int32,
        _channel: int32,
        _unit: *mut i32,
    ) -> tresult {
        kResultFalse
    }

    unsafe fn setUnitProgramData(
        &self,
        _list: int32,
        _index: int32,
        _data: *mut IBStream,
    ) -> tresult {
        kResultFalse
    }
}
