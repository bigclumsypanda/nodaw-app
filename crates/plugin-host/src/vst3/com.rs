use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::{c_void, CStr};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use vst3::Steinberg::Vst::{
    IAttributeList, IAttributeListTrait, IComponentHandler, IComponentHandler2,
    IComponentHandler2Trait, IComponentHandlerTrait, IHostApplication, IHostApplicationTrait,
    IMessage, IMessageTrait, IPlugInterfaceSupport, IPlugInterfaceSupportTrait, IProgress,
    IProgressTrait, IProgress_, ParamID, ParamValue, String128, TChar,
};
use vst3::Steinberg::{
    int32, int64, kInvalidArgument, kNoInterface, kResultFalse, kResultOk, kResultTrue, tresult,
    uint32, FIDString, IBStream, IBStreamTrait, TBool, TUID,
};
use vst3::{Class, ComPtr, ComWrapper, Interface};

const HOST_NAME: &str = "NoDAW";

pub struct HostApplication;

impl Class for HostApplication {
    type Interfaces = (IHostApplication, IPlugInterfaceSupport);
}

impl IHostApplicationTrait for HostApplication {
    unsafe fn getName(&self, name: *mut String128) -> tresult {
        let Some(name) = name.as_mut() else {
            return kInvalidArgument;
        };

        write_wide(HOST_NAME, name);

        kResultOk
    }

    unsafe fn createInstance(
        &self,
        cid: *mut TUID,
        iid: *mut TUID,
        obj: *mut *mut c_void,
    ) -> tresult {
        if cid.is_null() || iid.is_null() || obj.is_null() {
            return kInvalidArgument;
        }

        let requested = guid(cid);
        let object = if requested == guid_of::<IMessage>() {
            ComWrapper::new(Message::default()).to_com_ptr::<vst3::Steinberg::FUnknown>()
        } else if requested == guid_of::<IAttributeList>() {
            ComWrapper::new(AttributeList::default()).to_com_ptr::<vst3::Steinberg::FUnknown>()
        } else {
            None
        };
        let Some(object) = object else {
            *obj = std::ptr::null_mut();

            return kNoInterface;
        };
        let pointer = object.as_ptr();

        ((*(*pointer).vtbl).queryInterface)(pointer, iid as *const TUID, obj)
    }
}

impl IPlugInterfaceSupportTrait for HostApplication {
    unsafe fn isPlugInterfaceSupported(&self, iid: *const TUID) -> tresult {
        use vst3::Steinberg::Vst::{
            IAudioProcessor, IComponent, IConnectionPoint, IEditController, IKeyswitchController,
            IMidiMapping, INoteExpressionController, IUnitInfo,
        };

        if iid.is_null() {
            return kInvalidArgument;
        }

        let asked = guid(iid);
        let supported = [
            guid_of::<IComponent>(),
            guid_of::<IAudioProcessor>(),
            guid_of::<IEditController>(),
            guid_of::<IConnectionPoint>(),
            guid_of::<IMidiMapping>(),
            guid_of::<IUnitInfo>(),
            guid_of::<INoteExpressionController>(),
            guid_of::<IKeyswitchController>(),
        ];

        if supported.contains(&asked) {
            kResultTrue
        } else {
            kResultFalse
        }
    }
}

fn guid(tuid: *const TUID) -> [u8; 16] {
    // SAFETY: callers checked the pointer; a TUID is 16 bytes.
    unsafe { std::ptr::read_unaligned(tuid as *const [u8; 16]) }
}

fn guid_of<I: Interface>() -> [u8; 16] {
    I::IID
}

#[derive(Default)]
pub struct Message {
    id: RefCell<Option<std::ffi::CString>>,
    attributes: RefCell<Option<ComPtr<IAttributeList>>>,
}

impl Class for Message {
    type Interfaces = (IMessage,);
}

impl IMessageTrait for Message {
    unsafe fn getMessageID(&self) -> FIDString {
        self.id
            .borrow()
            .as_ref()
            .map_or(std::ptr::null(), |id| id.as_ptr())
    }

    unsafe fn setMessageID(&self, id: FIDString) {
        *self.id.borrow_mut() = (!id.is_null()).then(|| CStr::from_ptr(id).to_owned());
    }

    unsafe fn getAttributes(&self) -> *mut IAttributeList {
        let mut attributes = self.attributes.borrow_mut();

        if attributes.is_none() {
            *attributes = ComWrapper::new(AttributeList::default()).to_com_ptr::<IAttributeList>();
        }

        attributes
            .as_ref()
            .map_or(std::ptr::null_mut(), |list| list.as_ptr())
    }
}

enum Attribute {
    Int(i64),
    Float(f64),
    Text(Vec<u16>),
    Binary(Vec<u8>),
}

#[derive(Default)]
pub struct AttributeList {
    values: RefCell<HashMap<Vec<u8>, Attribute>>,
}

impl Class for AttributeList {
    type Interfaces = (IAttributeList,);
}

fn key(id: FIDString) -> Option<Vec<u8>> {
    // SAFETY: attribute ids are NUL-terminated strings.
    (!id.is_null()).then(|| unsafe { CStr::from_ptr(id) }.to_bytes().to_vec())
}

impl IAttributeListTrait for AttributeList {
    unsafe fn setInt(&self, id: FIDString, value: int64) -> tresult {
        self.set(id, Attribute::Int(value))
    }

    unsafe fn getInt(&self, id: FIDString, value: *mut int64) -> tresult {
        match (
            self.values.borrow().get(&key(id).unwrap_or_default()),
            value.as_mut(),
        ) {
            (Some(Attribute::Int(stored)), Some(value)) => {
                *value = *stored;

                kResultOk
            }
            _ => kResultFalse,
        }
    }

    unsafe fn setFloat(&self, id: FIDString, value: f64) -> tresult {
        self.set(id, Attribute::Float(value))
    }

    unsafe fn getFloat(&self, id: FIDString, value: *mut f64) -> tresult {
        match (
            self.values.borrow().get(&key(id).unwrap_or_default()),
            value.as_mut(),
        ) {
            (Some(Attribute::Float(stored)), Some(value)) => {
                *value = *stored;

                kResultOk
            }
            _ => kResultFalse,
        }
    }

    unsafe fn setString(&self, id: FIDString, string: *const TChar) -> tresult {
        if string.is_null() {
            return kInvalidArgument;
        }

        let mut text = Vec::new();
        let mut index = 0;

        while *string.add(index) != 0 && index < 1 << 20 {
            text.push(*string.add(index));
            index += 1;
        }

        self.set(id, Attribute::Text(text))
    }

    unsafe fn getString(
        &self,
        id: FIDString,
        string: *mut TChar,
        size_in_bytes: uint32,
    ) -> tresult {
        let values = self.values.borrow();
        let Some(Attribute::Text(text)) = values.get(&key(id).unwrap_or_default()) else {
            return kResultFalse;
        };
        let capacity = size_in_bytes as usize / std::mem::size_of::<TChar>();

        if string.is_null() || capacity == 0 {
            return kInvalidArgument;
        }

        let count = text.len().min(capacity - 1);

        for (index, unit) in text.iter().take(count).enumerate() {
            *string.add(index) = *unit as TChar;
        }

        *string.add(count) = 0;

        kResultOk
    }

    unsafe fn setBinary(
        &self,
        id: FIDString,
        data: *const c_void,
        size_in_bytes: uint32,
    ) -> tresult {
        let bytes = if data.is_null() || size_in_bytes == 0 {
            Vec::new()
        } else {
            std::slice::from_raw_parts(data as *const u8, size_in_bytes as usize).to_vec()
        };

        self.set(id, Attribute::Binary(bytes))
    }

    unsafe fn getBinary(
        &self,
        id: FIDString,
        data: *mut *const c_void,
        size_in_bytes: *mut uint32,
    ) -> tresult {
        let values = self.values.borrow();
        let Some(Attribute::Binary(bytes)) = values.get(&key(id).unwrap_or_default()) else {
            return kResultFalse;
        };

        if data.is_null() || size_in_bytes.is_null() {
            return kInvalidArgument;
        }

        *data = bytes.as_ptr() as *const c_void;
        *size_in_bytes = bytes.len() as uint32;

        kResultOk
    }
}

impl AttributeList {
    fn set(&self, id: FIDString, value: Attribute) -> tresult {
        let Some(key) = key(id) else {
            return kInvalidArgument;
        };

        self.values.borrow_mut().insert(key, value);

        kResultOk
    }
}

#[derive(Default)]
pub struct MemoryStream {
    data: RefCell<(Vec<u8>, usize)>,
}

impl Class for MemoryStream {
    type Interfaces = (IBStream,);
}

impl MemoryStream {
    pub fn reader(bytes: &[u8]) -> ComWrapper<Self> {
        ComWrapper::new(Self {
            data: RefCell::new((bytes.to_vec(), 0)),
        })
    }

    pub fn writer() -> ComWrapper<Self> {
        ComWrapper::new(Self::default())
    }

    pub fn bytes(&self) -> Vec<u8> {
        self.data.borrow().0.clone()
    }
}

const STREAM_LIMIT: usize = 48 << 20;

impl IBStreamTrait for MemoryStream {
    unsafe fn read(
        &self,
        buffer: *mut c_void,
        num_bytes: int32,
        num_bytes_read: *mut int32,
    ) -> tresult {
        let mut data = self.data.borrow_mut();
        let (bytes, position) = &mut *data;
        let wanted = num_bytes.max(0) as usize;
        let count = wanted.min(bytes.len().saturating_sub(*position));

        if count > 0 && !buffer.is_null() {
            std::ptr::copy_nonoverlapping(bytes.as_ptr().add(*position), buffer as *mut u8, count);
        }

        *position += count;

        if let Some(read) = num_bytes_read.as_mut() {
            *read = count as int32;
        }

        // A short read is not an error: the SDK's memory stream succeeds with the count, and plugins read state in fixed-size chunks.
        kResultOk
    }

    unsafe fn write(
        &self,
        buffer: *mut c_void,
        num_bytes: int32,
        num_bytes_written: *mut int32,
    ) -> tresult {
        let mut data = self.data.borrow_mut();
        let (bytes, position) = &mut *data;
        let count = num_bytes.max(0) as usize;

        if buffer.is_null() || *position + count > STREAM_LIMIT {
            return kResultFalse;
        }

        let end = *position + count;

        if bytes.len() < end {
            bytes.resize(end, 0);
        }

        std::ptr::copy_nonoverlapping(
            buffer as *const u8,
            bytes.as_mut_ptr().add(*position),
            count,
        );
        *position = end;

        if let Some(written) = num_bytes_written.as_mut() {
            *written = count as int32;
        }

        kResultOk
    }

    unsafe fn seek(&self, pos: int64, mode: int32, result: *mut int64) -> tresult {
        use vst3::Steinberg::IBStream_::IStreamSeekMode_::{kIBSeekCur, kIBSeekEnd, kIBSeekSet};

        let mut data = self.data.borrow_mut();
        let (bytes, position) = &mut *data;
        let base = match mode as u32 {
            mode if mode == kIBSeekSet as u32 => 0,
            mode if mode == kIBSeekCur as u32 => *position as i64,
            mode if mode == kIBSeekEnd as u32 => bytes.len() as i64,
            _ => return kInvalidArgument,
        };
        let target = base + pos;

        if target < 0 || target as usize > STREAM_LIMIT {
            return kResultFalse;
        }

        *position = target as usize;

        if let Some(result) = result.as_mut() {
            *result = target;
        }

        kResultOk
    }

    unsafe fn tell(&self, pos: *mut int64) -> tresult {
        match pos.as_mut() {
            Some(pos) => {
                *pos = self.data.borrow().1 as int64;

                kResultOk
            }
            None => kInvalidArgument,
        }
    }
}

#[derive(Default)]
pub struct HandlerState {
    pub edits: Mutex<Vec<(ParamID, f64)>>,
    pub restart: AtomicI32,
    pub dirty: AtomicBool,
    pub progress: Mutex<Vec<u64>>,
    next_progress: AtomicU64,
}

impl HandlerState {
    pub fn take_edits(&self) -> Vec<(ParamID, f64)> {
        self.edits
            .lock()
            .map(|mut edits| std::mem::take(&mut *edits))
            .unwrap_or_default()
    }

    pub fn take_restart(&self) -> i32 {
        self.restart.swap(0, Ordering::AcqRel)
    }

    pub fn busy(&self) -> bool {
        self.progress
            .lock()
            .map(|progress| !progress.is_empty())
            .unwrap_or(false)
    }
}

pub struct ComponentHandler {
    pub state: Arc<HandlerState>,
}

impl Class for ComponentHandler {
    type Interfaces = (IComponentHandler, IComponentHandler2, IProgress);
}

impl IComponentHandlerTrait for ComponentHandler {
    unsafe fn beginEdit(&self, _id: ParamID) -> tresult {
        kResultOk
    }

    unsafe fn performEdit(&self, id: ParamID, value_normalized: f64) -> tresult {
        if let Ok(mut edits) = self.state.edits.lock() {
            if edits.len() >= 4_096 {
                edits.remove(0);
            }

            edits.push((id, value_normalized));
        }

        kResultOk
    }

    unsafe fn endEdit(&self, _id: ParamID) -> tresult {
        kResultOk
    }

    unsafe fn restartComponent(&self, flags: int32) -> tresult {
        self.state.restart.fetch_or(flags, Ordering::AcqRel);

        kResultOk
    }
}

impl IComponentHandler2Trait for ComponentHandler {
    unsafe fn setDirty(&self, state: TBool) -> tresult {
        if state != 0 {
            self.state.dirty.store(true, Ordering::Release);
        }

        kResultOk
    }

    unsafe fn requestOpenEditor(&self, _name: FIDString) -> tresult {
        kResultFalse
    }

    unsafe fn startGroupEdit(&self) -> tresult {
        kResultOk
    }

    unsafe fn finishGroupEdit(&self) -> tresult {
        kResultOk
    }
}

impl IProgressTrait for ComponentHandler {
    unsafe fn start(
        &self,
        kind: IProgress_::ProgressType,
        _description: *const vst3::Steinberg::tchar,
        id: *mut IProgress_::ID,
    ) -> tresult {
        let Some(id) = id.as_mut() else {
            return kInvalidArgument;
        };
        let next = self.state.next_progress.fetch_add(1, Ordering::AcqRel) + 1;

        if kind != IProgress_::ProgressType_::AsyncStateRestoration {
            *id = next;

            return kResultOk;
        }

        if let Ok(mut progress) = self.state.progress.lock() {
            if progress.len() >= 64 {
                progress.remove(0);
            }

            progress.push(next);
        }

        *id = next;

        kResultOk
    }

    unsafe fn update(&self, _id: IProgress_::ID, _value: ParamValue) -> tresult {
        kResultOk
    }

    unsafe fn finish(&self, id: IProgress_::ID) -> tresult {
        if let Ok(mut progress) = self.state.progress.lock() {
            progress.retain(|open| *open != id);
        }

        kResultOk
    }
}

pub fn write_wide(text: &str, target: &mut String128) {
    let mut length = 0;

    for (unit, slot) in text.encode_utf16().zip(target.iter_mut().take(127)) {
        *slot = unit as TChar;
        length += 1;
    }

    target[length] = 0;
}
