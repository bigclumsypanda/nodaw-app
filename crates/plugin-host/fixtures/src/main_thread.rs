use std::ffi::CStr;
use std::io::{Read, Write};
use std::sync::atomic::Ordering;

use clack_extensions::audio_ports::{
    AudioPortFlags, AudioPortInfo, AudioPortInfoWriter, AudioPortType, PluginAudioPortsImpl,
};
use clack_extensions::latency::PluginLatencyImpl;
use clack_extensions::note_ports::{
    NoteDialect, NoteDialects, NotePortInfo, NotePortInfoWriter, PluginNotePortsImpl,
};
use clack_extensions::params::{
    ParamDisplayWriter, ParamInfo, ParamInfoFlags, ParamInfoWriter, PluginMainThreadParams,
};
use clack_extensions::preset_discovery::prelude::*;
use clack_extensions::remote_controls::{
    PluginRemoteControlsImpl, RemoteControlsPage, RemoteControlsPageWriter,
};
use clack_extensions::state::PluginStateImpl;
use clack_plugin::prelude::*;
use clack_plugin::stream::{InputStream, OutputStream};

use crate::{
    state_bytes, Behaviour, FixtureMainThread, ACTIVATIONS_ID, COMMAND_ID, DELAY_FRAMES, PARAM_ID,
};

pub(crate) fn checksum(blob: &[u8]) -> u32 {
    blob.iter().fold(0u32, |sum, byte| {
        sum.wrapping_mul(31).wrapping_add(u32::from(*byte))
    })
}

impl PluginAudioPortsImpl for FixtureMainThread<'_> {
    fn count(&self, is_input: bool) -> u32 {
        u32::from(!is_input || !self.shared.behaviour.is_instrument())
    }

    fn get(&self, index: u32, _is_input: bool, writer: &mut AudioPortInfoWriter) {
        if index == 0 {
            writer.set(&AudioPortInfo {
                id: ClapId::new(0),
                name: b"main",
                channel_count: 2,
                flags: AudioPortFlags::IS_MAIN,
                port_type: Some(AudioPortType::STEREO),
                in_place_pair: None,
            });
        }
    }
}

impl PluginNotePortsImpl for FixtureMainThread<'_> {
    fn count(&self, is_input: bool) -> u32 {
        u32::from(is_input && self.shared.behaviour.is_instrument())
    }

    fn get(&self, index: u32, _is_input: bool, writer: &mut NotePortInfoWriter) {
        if index == 0 {
            let midi_only = self.shared.behaviour == Behaviour::MidiTone;

            writer.set(&NotePortInfo {
                id: ClapId::new(0),
                name: b"notes",
                preferred_dialect: Some(if midi_only {
                    NoteDialect::Midi
                } else {
                    NoteDialect::Clap
                }),
                supported_dialects: if midi_only {
                    NoteDialects::MIDI
                } else {
                    NoteDialects::CLAP | NoteDialects::MIDI
                },
            });
        }
    }
}

impl PluginMainThreadParams for FixtureMainThread<'_> {
    fn count(&self) -> u32 {
        self.shared.behaviour.param_count()
    }

    fn get_info(&self, index: u32, info: &mut ParamInfoWriter) {
        if index >= self.shared.behaviour.param_count() {
            return;
        }

        let level: &[u8] = match (
            self.shared.behaviour,
            self.shared.renamed.load(Ordering::Acquire),
        ) {
            (Behaviour::Gain, _) => b"gain",
            (_, true) => b"renamed",
            _ => b"level",
        };
        let id = self.shared.behaviour.param_ids()[index as usize];
        let (name, max, flags): (&[u8], f64, ParamInfoFlags) = match id {
            PARAM_ID => (level, 1.0, ParamInfoFlags::IS_AUTOMATABLE),
            COMMAND_ID => (b"command", 8.0, ParamInfoFlags::IS_STEPPED),
            ACTIVATIONS_ID => (b"activations", 1_000.0, ParamInfoFlags::IS_READONLY),
            _ => (b"position", 1.0e12, ParamInfoFlags::IS_READONLY),
        };

        info.set(&ParamInfo {
            id: ClapId::new(id),
            flags,
            cookie: if id == PARAM_ID {
                crate::level_cookie()
            } else {
                Default::default()
            },
            name,
            module: b"main",
            min_value: 0.0,
            max_value: max,
            default_value: if id == PARAM_ID { 0.5 } else { 0.0 },
        });
    }

    fn get_value(&self, id: ClapId) -> Option<f64> {
        if !self.shared.behaviour.param_ids().contains(&id.get()) {
            return None;
        }

        match id.get() {
            PARAM_ID => Some(self.shared.param()),
            COMMAND_ID => Some(0.0),
            ACTIVATIONS_ID => Some(f64::from(self.shared.activations.load(Ordering::Acquire))),
            _ => Some(self.shared.position.load(Ordering::Acquire) as f64),
        }
    }

    fn value_to_text(
        &self,
        id: ClapId,
        value: f64,
        writer: &mut ParamDisplayWriter,
    ) -> std::fmt::Result {
        if id != PARAM_ID {
            return std::fmt::Write::write_fmt(writer, format_args!("{value:.0}"));
        }

        std::fmt::Write::write_fmt(writer, format_args!("{:.0} %", value * 100.0))
    }

    fn text_to_value(&self, _id: ClapId, text: &CStr) -> Option<f64> {
        text.to_str()
            .ok()?
            .trim_end_matches('%')
            .trim()
            .parse::<f64>()
            .ok()
            .map(|percent| percent / 100.0)
    }

    fn flush(&self, input: &InputEvents, _output: &mut OutputEvents) {
        for event in input {
            self.shared.handle(event);
        }
    }
}

impl PluginRemoteControlsImpl for FixtureMainThread<'_> {
    fn count(&self) -> u32 {
        u32::from(self.shared.behaviour.param_ids().contains(&PARAM_ID))
    }

    fn get(&self, index: u32, writer: &mut RemoteControlsPageWriter) {
        if index != 0 || PluginRemoteControlsImpl::count(self) == 0 {
            return;
        }

        writer.set(&RemoteControlsPage {
            section_name: b"Fixture",
            page_id: ClapId::new(1),
            page_name: b"Main",
            param_ids: [
                Some(ClapId::new(PARAM_ID)),
                None,
                None,
                None,
                None,
                None,
                None,
                None,
            ],
            is_for_preset: false,
        });
    }
}

impl PluginStateImpl for FixtureMainThread<'_> {
    fn save(&self, output: &mut OutputStream) -> Result<(), PluginError> {
        if (self.shared.param() - crate::SAVE_FAILS_AT).abs() < 1e-6 {
            return Err(PluginError::Message("save failed"));
        }

        let blob = self
            .shared
            .blob
            .lock()
            .map_err(|_| PluginError::Message("blob"))?;

        output.write_all(&state_bytes(self.shared.param(), &blob))?;

        Ok(())
    }

    fn load(&self, input: &mut InputStream) -> Result<(), PluginError> {
        let mut bytes = Vec::new();

        input.read_to_end(&mut bytes)?;

        let level = bytes.get(..8).ok_or(PluginError::Message("short state"))?;
        let level = f64::from_le_bytes(
            level
                .try_into()
                .map_err(|_| PluginError::Message("short state"))?,
        );
        let rest = &bytes[8..];
        let blob = if rest.is_empty() {
            Vec::new()
        } else {
            let length = u32::from_le_bytes(
                rest.get(..4)
                    .ok_or(PluginError::Message("short state"))?
                    .try_into()
                    .map_err(|_| PluginError::Message("short state"))?,
            ) as usize;
            let blob = rest
                .get(4..4 + length)
                .ok_or(PluginError::Message("short state"))?;
            let sum = rest
                .get(4 + length..8 + length)
                .ok_or(PluginError::Message("short state"))?;

            if u32::from_le_bytes(
                sum.try_into()
                    .map_err(|_| PluginError::Message("short state"))?,
            ) != checksum(blob)
            {
                return Err(PluginError::Message("state checksum mismatch"));
            }

            blob.to_vec()
        };

        self.shared.set_param(level);
        *self
            .shared
            .blob
            .lock()
            .map_err(|_| PluginError::Message("blob"))? = blob;

        Ok(())
    }
}

impl clack_extensions::render::PluginRenderImpl for FixtureMainThread<'_> {
    fn has_hard_realtime_requirement(&self) -> bool {
        false
    }

    fn set(&self, mode: clack_extensions::render::RenderMode) -> Result<(), PluginError> {
        let offline = mode == clack_extensions::render::RenderMode::Offline;

        self.shared.offline.store(offline, Ordering::Release);

        Ok(())
    }
}

impl PluginLatencyImpl for FixtureMainThread<'_> {
    fn get(&self) -> u32 {
        if self.shared.behaviour == Behaviour::Delay {
            DELAY_FRAMES as u32
        } else {
            self.shared.latency.load(Ordering::Acquire)
        }
    }
}

pub(crate) const PRESETS: [(&CStr, &CStr, f64); 2] =
    [(c"Quiet", c"quiet", 0.25), (c"Loud", c"loud", 1.0)];

impl PluginPresetLoadImpl for FixtureMainThread<'_> {
    fn load_from_location(
        &self,
        location: Location,
        load_key: Option<&CStr>,
    ) -> Result<(), PluginError> {
        let Location::Plugin = location else {
            return Err(PluginError::Message("presets live inside the plugin"));
        };
        let preset = PRESETS
            .iter()
            .find(|(_, key, _)| Some(*key) == load_key)
            .ok_or(PluginError::Message("unknown preset"))?;

        self.shared.set_param(preset.2);

        Ok(())
    }
}

impl clack_extensions::gui::PluginGuiImpl for FixtureMainThread<'_> {
    fn is_api_supported(&self, configuration: clack_extensions::gui::GuiConfiguration) -> bool {
        configuration.is_floating
    }

    fn get_preferred_api(&self) -> Option<clack_extensions::gui::GuiConfiguration<'_>> {
        None
    }

    fn create(
        &self,
        configuration: clack_extensions::gui::GuiConfiguration,
    ) -> Result<(), PluginError> {
        if !configuration.is_floating {
            return Err(PluginError::Message("floating only"));
        }

        self.shared.gui.store(true, Ordering::Release);

        Ok(())
    }

    fn destroy(&self) {
        self.shared.gui.store(false, Ordering::Release);
    }

    fn set_scale(&self, _scale: f64) -> Result<(), PluginError> {
        Ok(())
    }

    fn get_size(&self) -> Option<clack_extensions::gui::GuiSize> {
        Some(clack_extensions::gui::GuiSize {
            width: 320,
            height: 200,
        })
    }

    fn set_size(&self, _size: clack_extensions::gui::GuiSize) -> Result<(), PluginError> {
        Ok(())
    }

    fn set_parent(&self, _window: clack_extensions::gui::Window) -> Result<(), PluginError> {
        Err(PluginError::Message("floating only"))
    }

    fn set_transient(&self, _window: clack_extensions::gui::Window) -> Result<(), PluginError> {
        Ok(())
    }

    fn show(&self) -> Result<(), PluginError> {
        Ok(())
    }

    fn hide(&self) -> Result<(), PluginError> {
        Ok(())
    }
}
