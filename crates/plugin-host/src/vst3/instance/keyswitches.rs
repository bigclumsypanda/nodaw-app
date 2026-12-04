use nodaw_plugin_ipc::control::{KeyswitchInfo, KeyswitchKind};
use vst3::Steinberg::kResultOk;
use vst3::Steinberg::Vst::{IKeyswitchController, IKeyswitchControllerTrait};

use super::super::wide_text;
use super::Instance;

impl Instance {
    pub fn keyswitches(&self) -> Vec<KeyswitchInfo> {
        let Some(controller) = self
            .controller
            .as_ref()
            .and_then(|controller| controller.cast::<IKeyswitchController>())
        else {
            return Vec::new();
        };
        let key = |value: i32| u8::try_from(value.clamp(0, 127)).unwrap_or(0);

        // SAFETY: main-thread queries into a zeroed plain-data struct.
        unsafe {
            (0..controller.getKeyswitchCount(0, 0).clamp(0, 128))
                .filter_map(|index| {
                    let mut info: vst3::Steinberg::Vst::KeyswitchInfo = std::mem::zeroed();

                    (controller.getKeyswitchInfo(0, 0, index, &mut info) == kResultOk).then(|| {
                        KeyswitchInfo {
                            title: wide_text(&info.title),
                            short_title: wide_text(&info.shortTitle),
                            key: key(if info.keyRemapped >= 0 && info.keyRemapped <= 127 {
                                info.keyRemapped
                            } else {
                                info.keyswitchMin
                            }),
                            kind: match info.typeId {
                                1 => KeyswitchKind::OnTheFly,
                                2 => KeyswitchKind::OnRelease,
                                3 => KeyswitchKind::KeyRange,
                                _ => KeyswitchKind::NoteOn,
                            },
                            min: key(info.keyswitchMin),
                            max: key(info.keyswitchMax),
                        }
                    })
                })
                .collect()
        }
    }
}
