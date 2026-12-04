#![allow(non_snake_case)]
// The bindings' enums are `i32` with MSVC and `u32` elsewhere: a cast needed on one is a no-op on the other.
#![allow(clippy::unnecessary_cast)]

mod gain;
mod text;
mod tone;
mod tone_controller;

use std::ffi::c_void;

use vst3::Steinberg::Vst::{IComponent, IEditController};
use vst3::Steinberg::{
    int32, kInvalidArgument, kResultFalse, kResultOk, tresult, FIDString, FUnknown, IPluginFactory,
    IPluginFactory2, IPluginFactory2Trait, IPluginFactoryTrait, PClassInfo, PClassInfo2,
    PClassInfo_, PFactoryInfo, TUID,
};
use vst3::{uid, Class, ComWrapper};

pub const TONE_CLASS: TUID = uid(0x4E6F4441, 0x57546F6E, 0x65436F6D, 0x706F6E74);
pub const TONE_CONTROLLER_CLASS: TUID = uid(0x4E6F4441, 0x57546F6E, 0x65436F6E, 0x74726F6C);
pub const GAIN_CLASS: TUID = uid(0x4E6F4441, 0x57476169, 0x6E456666, 0x65637400);

pub const TONE_ID: &str = "vst3.4E6F444157546F6E65436F6D706F6E74";
pub const GAIN_ID: &str = "vst3.4E6F4441574761696E45666665637400";

pub const LEVEL: u32 = 1;
pub const MODE: u32 = 2;
pub const PROGRAM: u32 = 3;
pub const ZOOM: u32 = 4;

pub const MODE_STEPS: i32 = 3;
pub const PROGRAMS: [(&str, f64); 2] = [("Quiet", 0.2), ("Loud", 0.8)];
pub const PROGRAM_LIST: i32 = 7;

const VENDOR: &str = "NoDAW Tests";

struct Factory;

impl Class for Factory {
    type Interfaces = (IPluginFactory2,);
}

const CLASSES: [(TUID, &str, &str, &str); 3] = [
    (
        TONE_CLASS,
        "Audio Module Class",
        "NoDAW Test Tone",
        "Instrument|Synth",
    ),
    (
        TONE_CONTROLLER_CLASS,
        "Component Controller Class",
        "NoDAW Test Tone",
        "",
    ),
    (GAIN_CLASS, "Audio Module Class", "NoDAW Test Gain", "Fx"),
];

impl IPluginFactoryTrait for Factory {
    unsafe fn getFactoryInfo(&self, info: *mut PFactoryInfo) -> tresult {
        let Some(info) = info.as_mut() else {
            return kInvalidArgument;
        };

        text::copy(VENDOR, &mut info.vendor);
        text::copy("https://nodaw.app", &mut info.url);
        text::copy("", &mut info.email);
        info.flags = 0;

        kResultOk
    }

    unsafe fn countClasses(&self) -> int32 {
        CLASSES.len() as int32
    }

    unsafe fn getClassInfo(&self, index: int32, info: *mut PClassInfo) -> tresult {
        let (Some((cid, category, name, _)), Some(info)) =
            (CLASSES.get(index as usize), info.as_mut())
        else {
            return kInvalidArgument;
        };

        info.cid = *cid;
        info.cardinality = PClassInfo_::ClassCardinality_::kManyInstances as int32;
        text::copy(category, &mut info.category);
        text::copy(name, &mut info.name);

        kResultOk
    }

    unsafe fn createInstance(
        &self,
        cid: FIDString,
        iid: FIDString,
        obj: *mut *mut c_void,
    ) -> tresult {
        let class = *(cid as *const TUID);
        let object = match class {
            TONE_CLASS => ComWrapper::new(tone::ToneComponent::new())
                .to_com_ptr::<IComponent>()
                .map(|pointer| pointer.into_raw() as *mut FUnknown),
            TONE_CONTROLLER_CLASS => ComWrapper::new(tone_controller::ToneController::new())
                .to_com_ptr::<IEditController>()
                .map(|pointer| pointer.into_raw() as *mut FUnknown),
            GAIN_CLASS => ComWrapper::new(gain::Gain::new())
                .to_com_ptr::<IComponent>()
                .map(|pointer| pointer.into_raw() as *mut FUnknown),
            _ => None,
        };
        let Some(object) = object else {
            return kResultFalse;
        };
        let result = ((*(*object).vtbl).queryInterface)(object, iid as *const TUID, obj);

        ((*(*object).vtbl).release)(object);

        result
    }
}

impl IPluginFactory2Trait for Factory {
    unsafe fn getClassInfo2(&self, index: int32, info: *mut PClassInfo2) -> tresult {
        let (Some((cid, category, name, categories)), Some(info)) =
            (CLASSES.get(index as usize), info.as_mut())
        else {
            return kInvalidArgument;
        };

        info.cid = *cid;
        info.cardinality = PClassInfo_::ClassCardinality_::kManyInstances as int32;
        text::copy(category, &mut info.category);
        text::copy(name, &mut info.name);
        info.classFlags = 0;
        text::copy(categories, &mut info.subCategories);
        text::copy(VENDOR, &mut info.vendor);
        text::copy("1.2.3", &mut info.version);
        text::copy("VST 3.7", &mut info.sdkVersion);

        kResultOk
    }
}

#[cfg(target_os = "linux")]
#[no_mangle]
extern "system" fn ModuleEntry(_library: *mut c_void) -> bool {
    true
}

#[cfg(target_os = "linux")]
#[no_mangle]
extern "system" fn ModuleExit() -> bool {
    true
}

#[cfg(target_os = "windows")]
#[no_mangle]
extern "system" fn InitDll() -> bool {
    true
}

#[cfg(target_os = "windows")]
#[no_mangle]
extern "system" fn ExitDll() -> bool {
    true
}

#[no_mangle]
extern "system" fn GetPluginFactory() -> *mut IPluginFactory {
    ComWrapper::new(Factory)
        .to_com_ptr::<IPluginFactory>()
        .map_or(std::ptr::null_mut(), |factory| factory.into_raw())
}
