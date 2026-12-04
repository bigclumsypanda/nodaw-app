use std::ffi::{CStr, CString};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64};

use clack_extensions::preset_discovery::prelude::*;
use clack_plugin::entry::prelude::*;
use clack_plugin::prelude::*;
use clack_plugin::utils::UniversalPluginId;

use crate::main_thread::PRESETS;

use crate::{
    Behaviour, Fixture, FixtureMainThread, FixtureShared, CALLBACKS, CRASH, DELAY, GAIN, HANG,
    MIDI_TONE, OFFLINE_CRASH, SLOW_LOADER, SLOW_LOAD_MS, TONE,
};

pub struct FixtureEntry {
    plugins: PluginFactoryWrapper<FixtureFactory>,
    presets: PresetDiscoveryFactoryWrapper<FixturePresets>,
}

impl Entry for FixtureEntry {
    fn new(_bundle_path: Option<&CStr>) -> Result<Self, EntryLoadError> {
        match std::env::var("NODAW_FIXTURE_ENTRY").as_deref() {
            Ok("crash") => std::process::abort(),
            Ok("hang") => loop {
                std::thread::sleep(std::time::Duration::from_secs(3_600));
            },
            _ => {}
        }

        use clack_plugin::plugin::features::{AUDIO_EFFECT, INSTRUMENT, STEREO, SYNTHESIZER};

        let descriptor = |id: &str, name: &str, instrument: bool| {
            let features: &[&CStr] = if instrument {
                &[INSTRUMENT, SYNTHESIZER, STEREO]
            } else {
                &[AUDIO_EFFECT, STEREO]
            };

            PluginDescriptor::new(id, name)
                .with_vendor("NoDAW tests")
                .with_version("1.0.0")
                .with_features(features.iter().copied())
        };

        Ok(Self {
            plugins: PluginFactoryWrapper::new(FixtureFactory {
                descriptors: vec![
                    descriptor(TONE, "Test Tone", true),
                    descriptor(GAIN, "Test Gain", false),
                    descriptor(DELAY, "Test Delay", false),
                    descriptor(CRASH, "Test Crash", true),
                    descriptor(HANG, "Test Hang", true),
                    descriptor(MIDI_TONE, "Test MIDI Tone", true),
                    descriptor(CALLBACKS, "Test Callbacks", true),
                    descriptor(SLOW_LOADER, "Test Slow Loader", true),
                    descriptor(OFFLINE_CRASH, "Test Offline Crash", true),
                ],
            }),
            presets: PresetDiscoveryFactoryWrapper::new(FixturePresets {
                descriptor: ProviderDescriptor::new("org.nodaw.test.presets", "Test presets"),
            }),
        })
    }

    fn declare_factories<'a>(&'a self, builder: &mut EntryFactories<'a>) {
        builder
            .register_factory(&self.plugins)
            .register_factory(&self.presets);
    }
}

pub struct FixtureFactory {
    descriptors: Vec<PluginDescriptor>,
}

impl PluginFactoryImpl for FixtureFactory {
    fn plugin_count(&self) -> u32 {
        self.descriptors.len() as u32
    }

    fn plugin_descriptor(&self, index: u32) -> Option<&PluginDescriptor> {
        self.descriptors.get(index as usize)
    }

    fn create_plugin<'a>(
        &'a self,
        host_info: HostInfo<'a>,
        plugin_id: &CStr,
    ) -> Option<PluginInstance<'a>> {
        let behaviour = Behaviour::of(plugin_id)?;
        let descriptor = self
            .descriptors
            .iter()
            .find(|descriptor| descriptor.id() == Some(plugin_id))?;

        Some(PluginInstance::new::<Fixture>(
            host_info,
            descriptor,
            move |_| {
                Ok(FixtureShared {
                    behaviour,
                    param: AtomicU64::new(0.5f64.to_bits()),
                    command: AtomicU32::new(0),
                    main_command: AtomicU32::new(0),
                    activations: AtomicU32::new(0),
                    renamed: AtomicBool::new(false),
                    flush_pending: AtomicBool::new(false),
                    position: AtomicU64::new(0),
                    latency: AtomicU32::new(0),
                    blob: std::sync::Mutex::new(Vec::new()),
                    gui: AtomicBool::new(false),
                    loaded: load_samples(behaviour),
                    offline: AtomicBool::new(false),
                })
            },
            |host, shared| Ok(FixtureMainThread { shared, host }),
        ))
    }
}

pub struct FixturePresets {
    descriptor: ProviderDescriptor,
}

impl PresetDiscoveryFactoryImpl for FixturePresets {
    fn provider_count(&self) -> u32 {
        1
    }

    fn provider_descriptor(&self, index: u32) -> Option<&ProviderDescriptor> {
        (index == 0).then_some(&self.descriptor)
    }

    fn create_provider<'a>(
        &'a self,
        indexer: IndexerInfo<'a>,
        provider_id: &CStr,
    ) -> Option<ProviderInstance<'a>> {
        if Some(provider_id) != self.descriptor.id() {
            return None;
        }

        Some(ProviderInstance::new(
            indexer,
            &self.descriptor,
            |mut indexer| {
                indexer.declare_location(LocationInfo {
                    name: c"Factory",
                    flags: Flags::IS_FACTORY_CONTENT,
                    location: Location::Plugin,
                })?;

                Ok(FixturePresetProvider)
            },
        ))
    }
}

pub struct FixturePresetProvider;

impl<'a> ProviderImpl<'a> for FixturePresetProvider {
    fn get_metadata(
        &mut self,
        location: Location,
        receiver: &mut MetadataReceiver,
    ) -> Result<(), PluginError> {
        if !matches!(location, Location::Plugin) {
            return Err(PluginError::Message("presets live inside the plugin"));
        }

        for (name, key, _) in PRESETS {
            let key = CString::from(key);

            receiver
                .begin_preset(Some(name), Some(&key))?
                .add_plugin_id(UniversalPluginId::clap(c"org.nodaw.test.tone"));
        }

        Ok(())
    }
}

clack_export_entry!(FixtureEntry);

fn load_samples(behaviour: Behaviour) -> std::sync::Arc<AtomicBool> {
    let loaded = std::sync::Arc::new(AtomicBool::new(behaviour != Behaviour::SlowLoader));

    if behaviour == Behaviour::SlowLoader {
        let flag = loaded.clone();

        std::thread::spawn(move || {
            use std::io::Read;

            let started = std::time::Instant::now();
            let mut chunk = vec![0u8; 1 << 20];
            let library = library_file();

            while started.elapsed() < std::time::Duration::from_millis(SLOW_LOAD_MS) {
                if let Ok(mut file) = std::fs::File::open(&library) {
                    uncached(&file);

                    while file.read(&mut chunk).is_ok_and(|read| read > 0) {}
                }
            }

            #[cfg(target_os = "macos")]
            let _ = std::fs::remove_file(&library);

            flag.store(true, std::sync::atomic::Ordering::Release);
        });
    }

    loaded
}

#[cfg(not(target_os = "macos"))]
fn library_file() -> std::path::PathBuf {
    std::env::current_exe().unwrap_or_default()
}

#[cfg(target_os = "macos")]
fn library_file() -> std::path::PathBuf {
    use std::io::Write;

    let path = std::env::temp_dir().join(format!("nodaw-slow-loader-{}.bin", std::process::id()));

    if let Ok(mut file) = std::fs::File::create(&path) {
        uncached(&file);

        let block = vec![0x5au8; 1 << 20];

        for _ in 0..8 {
            let _ = file.write_all(&block);
        }
    }

    path
}

fn uncached(file: &std::fs::File) {
    #[cfg(target_os = "macos")]
    // SAFETY: `fcntl` on a descriptor the caller owns.
    unsafe {
        libc::fcntl(std::os::fd::AsRawFd::as_raw_fd(file), libc::F_NOCACHE, 1);
    }

    #[cfg(not(target_os = "macos"))]
    let _ = file;
}
