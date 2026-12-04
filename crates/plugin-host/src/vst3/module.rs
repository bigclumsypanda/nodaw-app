use std::path::{Path, PathBuf};

use vst3::ComPtr;
use vst3::Steinberg::{IPluginFactory, IPluginFactory2, IPluginFactory3};

type FactoryFn = unsafe extern "system" fn() -> *mut IPluginFactory;
type ExitFn = unsafe extern "system" fn() -> bool;

type Keepalive = Option<Box<dyn std::any::Any>>;

type Opened = (libloading::Library, Option<ExitFn>, Keepalive);

pub struct Module {
    factory: Option<ComPtr<IPluginFactory>>,
    exit: Option<ExitFn>,
    _keepalive: Keepalive,
    _library: libloading::Library,
}

impl Module {
    pub fn load(path: &Path) -> Result<Self, String> {
        let binary = binary(path)?;
        let (library, exit, keepalive) = open(path, &binary)?;
        // SAFETY: `GetPluginFactory` is the VST3 module entry point; the
        // returned factory is owned (reference count 1).
        let factory = unsafe {
            let get: libloading::Symbol<FactoryFn> = library
                .get(b"GetPluginFactory\0")
                .map_err(|_| "the file is not a VST3 module (no GetPluginFactory)".to_string())?;

            ComPtr::from_raw(get())
        };
        let factory = factory.ok_or("the VST3 module returned no plugin factory")?;

        Ok(Self {
            factory: Some(factory),
            exit,
            _keepalive: keepalive,
            _library: library,
        })
    }

    pub fn factory(&self) -> &ComPtr<IPluginFactory> {
        self.factory
            .as_ref()
            .expect("the factory lives as long as the module")
    }

    pub fn factory2(&self) -> Option<ComPtr<IPluginFactory2>> {
        self.factory().cast()
    }

    pub fn factory3(&self) -> Option<ComPtr<IPluginFactory3>> {
        self.factory().cast()
    }
}

impl Drop for Module {
    fn drop(&mut self) {
        self.factory = None;

        if let Some(exit) = self.exit {
            // SAFETY: called once, after the factory was released.
            unsafe {
                exit();
            }
        }
    }
}

fn binary(path: &Path) -> Result<PathBuf, String> {
    if path.is_file() {
        return Ok(path.to_path_buf());
    }

    #[cfg(target_os = "macos")]
    if let Some(executable) = macos_executable(path) {
        return Ok(executable);
    }

    let stem = path
        .file_stem()
        .ok_or("the VST3 bundle has no name")?
        .to_string_lossy()
        .to_string();
    let folder = path.join("Contents").join(platform_folder());
    let file = if cfg!(target_os = "windows") {
        folder.join(format!("{stem}.vst3"))
    } else {
        folder.join(format!("{stem}.so"))
    };

    if file.is_file() {
        return Ok(file);
    }

    std::fs::read_dir(&folder)
        .ok()
        .and_then(|entries| {
            entries
                .flatten()
                .map(|entry| entry.path())
                .find(|candidate| candidate.is_file())
        })
        .ok_or_else(|| {
            format!(
                "the VST3 bundle has no binary for this platform ({})",
                platform_folder()
            )
        })
}

fn platform_folder() -> &'static str {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => "x86_64-win",
        ("windows", "aarch64") => "arm64-win",
        ("windows", _) => "x86-win",
        ("macos", _) => "MacOS",
        (_, "aarch64") => "aarch64-linux",
        (_, "x86") => "i386-linux",
        _ => "x86_64-linux",
    }
}

#[cfg(target_os = "linux")]
fn open(_bundle: &Path, binary: &Path) -> Result<Opened, String> {
    use libloading::os::unix::{Library, RTLD_LOCAL, RTLD_NOW};

    type EntryFn = unsafe extern "system" fn(*mut std::ffi::c_void) -> bool;

    // SAFETY: loading a plugin runs its initialisers; that is the point of
    // the helper process.
    let library = unsafe { Library::open(Some(binary), RTLD_NOW | RTLD_LOCAL) }
        .map_err(|error| format!("cannot load the VST3 module: {error}"))?;
    let handle = library.into_raw();
    // SAFETY: `handle` came from `into_raw` just above.
    let library = unsafe { Library::from_raw(handle) };
    // SAFETY: the VST3 Linux entry points; `ModuleEntry` takes the library handle.
    let exit = unsafe {
        let entry = library.get::<EntryFn>(b"ModuleEntry\0").ok();
        let exit = library
            .get::<ExitFn>(b"ModuleExit\0")
            .ok()
            .map(|symbol| *symbol);

        if let Some(entry) = entry {
            if !entry(handle) {
                return Err("the VST3 module refused to initialize (ModuleEntry)".into());
            }
        }

        exit
    };

    Ok((library.into(), exit, None))
}

#[cfg(target_os = "windows")]
fn open(_bundle: &Path, binary: &Path) -> Result<Opened, String> {
    type InitFn = unsafe extern "system" fn() -> bool;

    // SAFETY: as on Linux.
    let library = unsafe { libloading::Library::new(binary) }
        .map_err(|error| format!("cannot load the VST3 module: {error}"))?;

    crate::module_pin::pin(binary);

    // SAFETY: the VST3 Windows entry points take no arguments.
    let exit = unsafe {
        if let Ok(init) = library.get::<InitFn>(b"InitDll\0") {
            if !init() {
                return Err("the VST3 module refused to initialize (InitDll)".into());
            }
        }

        library
            .get::<ExitFn>(b"ExitDll\0")
            .ok()
            .map(|symbol| *symbol)
    };

    Ok((library, exit, None))
}

#[cfg(target_os = "macos")]
fn macos_bundle(path: &Path) -> Option<core_foundation::bundle::CFBundle> {
    use core_foundation::bundle::CFBundle;
    use core_foundation::url::CFURL;

    path.is_dir()
        .then(|| CFURL::from_path(path, true))
        .flatten()
        .and_then(CFBundle::new)
}

#[cfg(target_os = "macos")]
fn macos_executable(path: &Path) -> Option<PathBuf> {
    macos_bundle(path)?.executable_url()?.to_path()
}

#[cfg(target_os = "macos")]
fn open(bundle: &Path, binary: &Path) -> Result<Opened, String> {
    use core_foundation::base::TCFType;
    use core_foundation::bundle::{CFBundle, CFBundleRef};

    type EntryFn = unsafe extern "system" fn(CFBundleRef) -> bool;

    let bundle: Option<CFBundle> = macos_bundle(bundle);
    // SAFETY: as on Linux.
    let library = unsafe { libloading::Library::new(binary) }
        .map_err(|error| format!("cannot load the VST3 module: {error}"))?;
    // SAFETY: the VST3 macOS entry points; `bundleEntry` takes the module's
    // bundle, which stays alive as long as the module (the keepalive).
    let exit = unsafe {
        if let (Some(bundle), Ok(entry)) = (&bundle, library.get::<EntryFn>(b"bundleEntry\0")) {
            if !entry(bundle.as_concrete_TypeRef()) {
                return Err("the VST3 module refused to initialize (bundleEntry)".into());
            }
        }

        library
            .get::<ExitFn>(b"bundleExit\0")
            .ok()
            .map(|symbol| *symbol)
    };
    let keepalive: Keepalive = bundle.map(|bundle| Box::new(bundle) as Box<dyn std::any::Any>);

    Ok((library, exit, keepalive))
}

#[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
fn open(_bundle: &Path, _binary: &Path) -> Result<Opened, String> {
    Err("VST3 hosting is not available on this platform".into())
}
