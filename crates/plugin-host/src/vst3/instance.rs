use std::collections::HashMap;
use std::sync::Arc;

use nodaw_plugin_ipc::control::ParamInfo;
use vst3::Steinberg::Vst::ParameterInfo_::ParameterFlags_::{
    kCanAutomate, kIsBypass, kIsHidden, kIsList, kIsProgramChange, kIsReadOnly,
};
use vst3::Steinberg::Vst::{
    BusDirections_, BusInfo, IAudioProcessor, IComponent, IComponentHandler, IComponentTrait,
    IConnectionPoint, IConnectionPointTrait, IEditController, IEditControllerTrait,
    IHostApplication, IMidiMapping, IMidiMappingTrait, INoteExpressionController,
    INoteExpressionControllerTrait, IUnitInfo, IUnitInfoTrait, MediaTypes_, NoteExpressionTypeInfo,
    ParamID, ParameterInfo, ProgramListInfo, UnitInfo,
};
use vst3::Steinberg::{
    kResultOk, kResultTrue, FUnknown, IPluginBaseTrait, IPluginFactory3Trait, IPluginFactoryTrait,
    TUID,
};
use vst3::{ComPtr, ComWrapper, Interface};

use super::com::{ComponentHandler, HandlerState, HostApplication, MemoryStream};
use super::module::Module;
use super::state::Chunks;
use super::{c_text, wide_text};

mod keyswitches;

pub struct Bus {
    pub name: String,
    pub channels: u32,
    pub main: bool,
}

pub struct ProgramList {
    pub id: i32,
    pub programs: Vec<String>,
    pub param: Option<ParamID>,
}

pub struct MidiMap {
    table: Box<[ParamID]>,
}

const CONTROLLERS: usize = 131;
const UNMAPPED: ParamID = ParamID::MAX;

impl MidiMap {
    pub fn get(&self, channel: u8, controller: usize) -> Option<ParamID> {
        let index = usize::from(channel & 0x0F) * CONTROLLERS + controller;

        self.table.get(index).copied().filter(|id| *id != UNMAPPED)
    }
}

pub struct Instance {
    // Released before the component: some plugins refuse to delete a component whose processor interface is still referenced.
    pub processor: ComPtr<IAudioProcessor>,
    pub component: ComPtr<IComponent>,
    pub controller: Option<ComPtr<IEditController>>,
    separate: bool,
    connection: Option<(ComPtr<IConnectionPoint>, ComPtr<IConnectionPoint>)>,
    pub handler: Arc<HandlerState>,
    handler_object: ComWrapper<ComponentHandler>,
    _host: ComWrapper<HostApplication>,
}

impl Instance {
    pub fn create(module: &Module, class: &TUID) -> Result<Self, String> {
        let host = ComWrapper::new(HostApplication);
        let context = host
            .to_com_ptr::<IHostApplication>()
            .ok_or("host context")?;
        let context = context.as_ptr() as *mut FUnknown;

        if let Some(factory) = module.factory3() {
            // SAFETY: the host object outlives every plugin object it was given to.
            unsafe {
                factory.setHostContext(context);
            }
        }

        let component: ComPtr<IComponent> =
            create(module, class).ok_or("the plugin could not create its audio component")?;

        // SAFETY: plain VST3 calls on the main thread, in the order the SDK's
        // hosting code makes them.
        unsafe {
            if component.initialize(context) != kResultOk {
                return Err("the plugin's audio component failed to initialize".into());
            }
        }

        let processor = component
            .cast::<IAudioProcessor>()
            .ok_or("the plugin is not an audio processor")?;
        let (controller, separate) = controller(module, &component, context);
        let state = Arc::new(HandlerState::default());
        let handler_object = ComWrapper::new(ComponentHandler {
            state: state.clone(),
        });
        let mut instance = Self {
            component,
            processor,
            controller,
            separate,
            connection: None,
            handler: state,
            handler_object,
            _host: host,
        };

        instance.connect();
        instance.sync_controller();

        if let (Some(controller), Some(handler)) = (
            &instance.controller,
            instance.handler_object.to_com_ptr::<IComponentHandler>(),
        ) {
            // SAFETY: the handler object lives as long as the instance.
            unsafe {
                controller.setComponentHandler(handler.as_ptr());
            }
        }

        Ok(instance)
    }

    fn connect(&mut self) {
        let Some(controller) = (self.separate)
            .then_some(self.controller.as_ref())
            .flatten()
        else {
            return;
        };
        let (Some(from), Some(to)) = (
            self.component.cast::<IConnectionPoint>(),
            controller.cast::<IConnectionPoint>(),
        ) else {
            return;
        };

        // SAFETY: both points live until `disconnect` in `Drop`.
        unsafe {
            from.connect(to.as_ptr());
            to.connect(from.as_ptr());
        }

        self.connection = Some((from, to));
    }

    fn sync_controller(&self) {
        if let Ok(component) = self.component_chunk() {
            self.apply_component_chunk_to_controller(&component);
        }
    }

    fn apply_component_chunk_to_controller(&self, chunk: &[u8]) {
        let Some(controller) = self.controller.as_ref().filter(|_| !chunk.is_empty()) else {
            return;
        };
        let stream = MemoryStream::reader(chunk);

        if let Some(stream) = stream.to_com_ptr::<vst3::Steinberg::IBStream>() {
            // SAFETY: the stream lives through the call.
            unsafe {
                controller.setComponentState(stream.as_ptr());
            }
        }
    }

    fn component_chunk(&self) -> Result<Vec<u8>, String> {
        let stream = MemoryStream::writer();
        let pointer = stream
            .to_com_ptr::<vst3::Steinberg::IBStream>()
            .ok_or("stream")?;

        // SAFETY: as above.
        if unsafe { self.component.getState(pointer.as_ptr()) } != kResultOk {
            return Err("the plugin could not save its state".into());
        }

        Ok(stream.bytes())
    }

    pub fn chunks(&self) -> Result<Chunks, String> {
        let component = self.component_chunk()?;
        let controller = match &self.controller {
            Some(controller) => {
                let stream = MemoryStream::writer();
                let pointer = stream
                    .to_com_ptr::<vst3::Steinberg::IBStream>()
                    .ok_or("stream")?;

                // SAFETY: as above. A controller without its own state writes
                // nothing; one that is the component too keeps its controller
                // state here, as the SDK's preset files do.
                unsafe {
                    controller.getState(pointer.as_ptr());
                }

                stream.bytes()
            }
            None => Vec::new(),
        };

        Ok(Chunks {
            component,
            controller,
        })
    }

    pub fn set_chunks(&self, chunks: &Chunks) -> Result<(), String> {
        if !chunks.component.is_empty() {
            let stream = MemoryStream::reader(&chunks.component);
            let pointer = stream
                .to_com_ptr::<vst3::Steinberg::IBStream>()
                .ok_or("stream")?;

            // SAFETY: as above.
            if unsafe { self.component.setState(pointer.as_ptr()) } != kResultOk {
                return Err("the plugin refused its state".into());
            }

            self.apply_component_chunk_to_controller(&chunks.component);
        }

        if let Some(controller) = (!chunks.controller.is_empty())
            .then_some(self.controller.as_ref())
            .flatten()
        {
            let stream = MemoryStream::reader(&chunks.controller);

            if let Some(pointer) = stream.to_com_ptr::<vst3::Steinberg::IBStream>() {
                // SAFETY: as above.
                unsafe {
                    controller.setState(pointer.as_ptr());
                }
            }
        }

        Ok(())
    }

    pub fn buses(&self, media: i32, input: bool) -> Vec<Bus> {
        let direction = if input {
            BusDirections_::kInput
        } else {
            BusDirections_::kOutput
        } as i32;
        // SAFETY: plain queries on the main thread.
        let count = unsafe { self.component.getBusCount(media, direction) }.clamp(0, 64);

        (0..count)
            .filter_map(|index| {
                // SAFETY: as above; `BusInfo` is plain data.
                let mut info: BusInfo = unsafe { std::mem::zeroed() };

                (unsafe {
                    self.component
                        .getBusInfo(media, direction, index, &mut info)
                } == kResultOk)
                    .then(|| Bus {
                        name: wide_text(&info.name),
                        channels: info.channelCount.max(0) as u32,
                        main: info.busType == vst3::Steinberg::Vst::BusTypes_::kMain as i32,
                    })
            })
            .collect()
    }

    pub fn audio_buses(&self, input: bool) -> Vec<Bus> {
        self.buses(MediaTypes_::kAudio as i32, input)
    }

    pub fn event_inputs(&self) -> Vec<Bus> {
        self.buses(MediaTypes_::kEvent as i32, true)
    }

    fn raw_params(&self) -> Vec<ParameterInfo> {
        let Some(controller) = &self.controller else {
            return Vec::new();
        };
        // SAFETY: plain queries on the main thread.
        let count = unsafe { controller.getParameterCount() }.clamp(0, 16_384);

        (0..count)
            .filter_map(|index| {
                // SAFETY: as above.
                let mut info: ParameterInfo = unsafe { std::mem::zeroed() };

                (unsafe { controller.getParameterInfo(index, &mut info) } == kResultOk)
                    .then_some(info)
            })
            .collect()
    }

    pub fn params(&self) -> Vec<ParamInfo> {
        let units = self.unit_names();

        self.raw_params()
            .iter()
            .map(|info| {
                let steps = info.stepCount.max(0) as f64;
                let max = if steps > 0.0 { steps } else { 1.0 };
                let normalized = self.normalized(info.id);
                let flags = info.flags;
                let text = |value: f64| self.value_text(info.id, value);

                ParamInfo {
                    id: info.id,
                    name: wide_text(&info.title),
                    module: units.get(&info.unitId).cloned().unwrap_or_default(),
                    min: 0.0,
                    max,
                    default: plain(info.defaultNormalizedValue, steps),
                    stepped: steps > 0.0,
                    enumerated: flags & kIsList != 0 || flags & kIsProgramChange != 0,
                    hidden: flags & kIsHidden != 0,
                    automatable: flags & kCanAutomate != 0 && flags & kIsReadOnly == 0,
                    text: [0.0, info.defaultNormalizedValue, 1.0]
                        .into_iter()
                        .filter_map(text)
                        .collect(),
                    value: plain(normalized, steps),
                    value_text: text(normalized),
                    bypass: flags & kIsBypass != 0,
                }
            })
            .collect()
    }

    pub fn steps(&self) -> Vec<(ParamID, u32)> {
        let mut steps: Vec<(ParamID, u32)> = self
            .raw_params()
            .iter()
            .map(|info| (info.id, info.stepCount.max(0) as u32))
            .collect();

        steps.sort_unstable();
        steps
    }

    pub fn normalized(&self, id: ParamID) -> f64 {
        // SAFETY: a main-thread query.
        self.controller.as_ref().map_or(0.0, |controller| unsafe {
            controller.getParamNormalized(id)
        })
    }

    pub fn set_normalized(&self, id: ParamID, value: f64) {
        if let Some(controller) = &self.controller {
            // SAFETY: a main-thread call.
            unsafe {
                controller.setParamNormalized(id, value.clamp(0.0, 1.0));
            }
        }
    }

    pub fn value_text(&self, id: ParamID, normalized: f64) -> Option<String> {
        let controller = self.controller.as_ref()?;
        let mut text = [0; 128];

        // SAFETY: a main-thread query into a String128.
        (unsafe { controller.getParamStringByValue(id, normalized, &mut text) } == kResultOk)
            .then(|| wide_text(&text))
            .filter(|text| !text.is_empty())
    }

    pub fn value_from_text(&self, id: ParamID, text: &str) -> Option<f64> {
        let controller = self.controller.as_ref()?;
        let mut wide: Vec<u16> = text.encode_utf16().take(127).collect();
        let mut normalized = 0.0;

        wide.push(0);

        // SAFETY: a main-thread query with a NUL-terminated UTF-16 string.
        let parsed = unsafe {
            controller.getParamValueByString(id, wide.as_mut_ptr().cast(), &mut normalized)
        } == kResultOk;

        (parsed && normalized.is_finite()).then_some(normalized.clamp(0.0, 1.0))
    }

    fn unit_info(&self) -> Option<ComPtr<IUnitInfo>> {
        self.controller
            .as_ref()
            .and_then(|controller| controller.cast::<IUnitInfo>())
    }

    fn units(&self) -> Vec<UnitInfo> {
        let Some(units) = self.unit_info() else {
            return Vec::new();
        };
        // SAFETY: main-thread queries.
        let count = unsafe { units.getUnitCount() }.clamp(0, 4_096);

        (0..count)
            .filter_map(|index| {
                // SAFETY: as above.
                let mut info: UnitInfo = unsafe { std::mem::zeroed() };

                (unsafe { units.getUnitInfo(index, &mut info) } == kResultOk).then_some(info)
            })
            .collect()
    }

    fn unit_names(&self) -> HashMap<i32, String> {
        let units = self.units();
        let by_id: HashMap<i32, &UnitInfo> = units.iter().map(|unit| (unit.id, unit)).collect();
        let path = |unit: &UnitInfo| {
            let mut names = Vec::new();
            let mut current = Some(unit);

            while let Some(unit) = current.filter(|unit| unit.id != 0 && names.len() < 8) {
                names.push(wide_text(&unit.name));
                current = by_id.get(&unit.parentUnitId).copied();
            }

            names.reverse();
            names.join("/")
        };

        units.iter().map(|unit| (unit.id, path(unit))).collect()
    }

    pub fn program_lists(&self) -> Vec<ProgramList> {
        let Some(units) = self.unit_info() else {
            return Vec::new();
        };
        let unit_list: HashMap<i32, i32> = self
            .units()
            .iter()
            .map(|unit| (unit.id, unit.programListId))
            .collect();
        let selectors: Vec<(i32, ParamID)> = self
            .raw_params()
            .iter()
            .filter(|info| info.flags & kIsProgramChange != 0)
            .filter_map(|info| unit_list.get(&info.unitId).map(|list| (*list, info.id)))
            .collect();
        // SAFETY: main-thread queries.
        let count = unsafe { units.getProgramListCount() }.clamp(0, 64);

        (0..count)
            .filter_map(|index| {
                // SAFETY: as above.
                let mut info: ProgramListInfo = unsafe { std::mem::zeroed() };

                if unsafe { units.getProgramListInfo(index, &mut info) } != kResultOk {
                    return None;
                }

                let programs = (0..info.programCount.clamp(0, 4_096))
                    .map(|program| {
                        let mut name = [0; 128];

                        // SAFETY: as above.
                        unsafe { units.getProgramName(info.id, program, &mut name) };

                        wide_text(&name)
                    })
                    .collect();

                Some(ProgramList {
                    id: info.id,
                    programs,
                    param: selectors
                        .iter()
                        .find(|(list, _)| *list == info.id)
                        .map(|(_, id)| *id),
                })
            })
            .collect()
    }

    pub fn midi_map(&self) -> MidiMap {
        let mapping = self
            .controller
            .as_ref()
            .and_then(|controller| controller.cast::<IMidiMapping>())
            .or_else(|| self.component.cast::<IMidiMapping>());
        let mut table = vec![UNMAPPED; 16 * CONTROLLERS].into_boxed_slice();

        if let Some(mapping) = mapping {
            for channel in 0..16 {
                for controller in 0..CONTROLLERS {
                    let mut id = UNMAPPED;

                    // SAFETY: main-thread queries.
                    let found = unsafe {
                        mapping.getMidiControllerAssignment(
                            0,
                            channel as i16,
                            controller as i16,
                            &mut id,
                        )
                    };

                    if found == kResultTrue || found == kResultOk {
                        table[channel * CONTROLLERS + controller] = id;
                    }
                }
            }
        }

        MidiMap { table }
    }

    pub fn note_expressions(&self) -> u8 {
        let Some(controller) = self
            .controller
            .as_ref()
            .and_then(|controller| controller.cast::<INoteExpressionController>())
        else {
            return 0;
        };
        let mut supported = 0u8;

        // SAFETY: main-thread queries into a zeroed plain-data struct.
        unsafe {
            for index in 0..controller.getNoteExpressionCount(0, 0).clamp(0, 256) {
                let mut info: NoteExpressionTypeInfo = std::mem::zeroed();

                if controller.getNoteExpressionInfo(0, 0, index, &mut info) == kResultOk
                    && info.typeId <= 5
                {
                    supported |= 1 << info.typeId;
                }
            }
        }

        supported
    }

    pub fn latency(&self) -> u32 {
        // SAFETY: a main-thread query.
        unsafe { vst3::Steinberg::Vst::IAudioProcessorTrait::getLatencySamples(&self.processor) }
    }
}

impl Drop for Instance {
    fn drop(&mut self) {
        // SAFETY: teardown: disconnect, release the handler, terminate the
        // controller then the component (JUCE's order; the SDK's PlugProvider
        // terminates the component first, and plugins accept either).
        unsafe {
            if let Some((from, to)) = self.connection.take() {
                from.disconnect(to.as_ptr());
                to.disconnect(from.as_ptr());
            }

            if let Some(controller) = &self.controller {
                controller.setComponentHandler(std::ptr::null_mut());

                if self.separate {
                    controller.terminate();
                }
            }

            self.controller = None;
            self.component.terminate();
        }
    }
}

fn create<I: Interface>(module: &Module, class: &TUID) -> Option<ComPtr<I>> {
    let mut object = std::ptr::null_mut();

    // SAFETY: the factory hands back an owned object of interface `I`, or null.
    unsafe {
        let result = module.factory().createInstance(
            class.as_ptr(),
            I::IID.as_ptr() as *const std::ffi::c_char,
            &mut object,
        );

        if result != kResultOk {
            return None;
        }

        ComPtr::from_raw(object as *mut I)
    }
}

fn controller(
    module: &Module,
    component: &ComPtr<IComponent>,
    context: *mut FUnknown,
) -> (Option<ComPtr<IEditController>>, bool) {
    if let Some(controller) = component.cast::<IEditController>() {
        return (Some(controller), false);
    }

    let mut class: TUID = [0; 16];

    // SAFETY: main-thread calls; a controller that fails to initialise is dropped.
    unsafe {
        if component.getControllerClassId(&mut class) != kResultOk {
            return (None, false);
        }

        let Some(controller) = create::<IEditController>(module, &class) else {
            return (None, false);
        };

        if controller.initialize(context) != kResultOk {
            return (None, false);
        }

        (Some(controller), true)
    }
}

pub fn plain(normalized: f64, steps: f64) -> f64 {
    if steps > 0.0 {
        (normalized.clamp(0.0, 1.0) * steps).round()
    } else {
        normalized.clamp(0.0, 1.0)
    }
}

pub fn normalized(plain: f64, steps: u32) -> f64 {
    if steps > 0 {
        (plain.round() / f64::from(steps)).clamp(0.0, 1.0)
    } else {
        plain.clamp(0.0, 1.0)
    }
}

pub fn audio_classes(module: &Module) -> Vec<(TUID, String)> {
    let factory = module.factory();
    // SAFETY: plain factory queries.
    let count = unsafe { factory.countClasses() }.clamp(0, 1_024);

    (0..count)
        .filter_map(|index| {
            // SAFETY: as above.
            let mut info: vst3::Steinberg::PClassInfo = unsafe { std::mem::zeroed() };

            (unsafe { factory.getClassInfo(index, &mut info) } == kResultOk
                && c_text(&info.category) == "Audio Module Class")
                .then(|| (info.cid, c_text(&info.name)))
        })
        .collect()
}
