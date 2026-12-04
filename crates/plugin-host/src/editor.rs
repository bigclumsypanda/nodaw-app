use std::ffi::CString;
use std::sync::atomic::Ordering;

use clack_extensions::gui::{GuiApiType, GuiConfiguration, GuiSize, PluginGui};
use clack_host::prelude::*;

use crate::handlers::SidecarHost;

#[cfg_attr(
    not(any(target_os = "linux", target_os = "macos", windows)),
    allow(dead_code)
)]
const DEFAULT_SIZE: GuiSize = GuiSize {
    width: 800,
    height: 600,
};

pub enum EditorEvent {
    Open,
    Closed,
}

pub struct Editor {
    floating: bool,
    #[cfg(any(target_os = "linux", target_os = "macos", windows))]
    window: Option<crate::window::HostWindow>,
}

impl Editor {
    pub fn floating(&self) -> bool {
        self.floating
    }
}

fn api() -> Option<GuiApiType<'static>> {
    if cfg!(target_os = "windows") {
        Some(GuiApiType::WIN32)
    } else if cfg!(target_os = "macos") {
        Some(GuiApiType::COCOA)
    } else if cfg!(unix) {
        Some(GuiApiType::X11)
    } else {
        None
    }
}

fn gui(instance: &mut PluginInstance<SidecarHost>) -> Result<PluginGui, String> {
    instance
        .plugin_handle()
        .get_extension::<PluginGui>()
        .ok_or_else(|| "the plugin has no editor; use its parameters in the Sound drawer".into())
}

pub fn open(instance: &mut PluginInstance<SidecarHost>, title: &str) -> Result<Editor, String> {
    let gui = gui(instance)?;
    let api = api().ok_or("plugin editors are not supported on this platform")?;
    let title = CString::new(title.replace('\0', " ")).map_err(|error| error.to_string())?;
    let floating = GuiConfiguration {
        api_type: api,
        is_floating: true,
    };

    instance.access_shared_handler(|shared| {
        shared.gui_closed.store(false, Ordering::Release);
        shared.gui_resize.store(0, Ordering::Release);
    });

    let handle = instance.plugin_handle();

    #[cfg(target_os = "macos")]
    if gui.is_api_supported(
        &handle,
        GuiConfiguration {
            api_type: api,
            is_floating: false,
        },
    ) {
        return embedded(instance, &gui, api, &title);
    }

    if gui.is_api_supported(&handle, floating) {
        gui.create(&handle, floating)
            .map_err(|error| format!("the plugin could not create its editor: {error}"))?;
        gui.suggest_title(&handle, &title);

        if let Err(error) = gui.show(&handle) {
            gui.destroy(&handle);

            return Err(format!("the plugin could not show its editor: {error}"));
        }

        return Ok(Editor {
            floating: true,
            #[cfg(any(target_os = "linux", target_os = "macos", windows))]
            window: None,
        });
    }

    embedded(instance, &gui, api, &title)
}

#[cfg(any(target_os = "linux", target_os = "macos", windows))]
fn embedded(
    instance: &mut PluginInstance<SidecarHost>,
    gui: &PluginGui,
    api: GuiApiType<'static>,
    title: &CString,
) -> Result<Editor, String> {
    use clack_extensions::gui::Window;

    let handle = instance.plugin_handle();
    let configuration = GuiConfiguration {
        api_type: api,
        is_floating: false,
    };

    if !gui.is_api_supported(&handle, configuration) {
        return Err("the plugin's editor needs a window system NoDAW does not offer here".into());
    }

    gui.create(&handle, configuration)
        .map_err(|error| format!("the plugin could not create its editor: {error}"))?;

    let size = gui.get_size(&handle).unwrap_or(DEFAULT_SIZE);
    let window = match crate::window::HostWindow::create(
        &title.to_string_lossy(),
        crate::window::WindowSize {
            width: size.width,
            height: size.height,
        },
        gui.can_resize(&handle),
    ) {
        Ok(window) => window,
        Err(error) => {
            gui.destroy(&handle);

            return Err(error);
        }
    };

    #[cfg(target_os = "linux")]
    let parent = Window::from_x11_handle(window.id().into());
    // SAFETY: the window outlives the GUI (see below).
    #[cfg(windows)]
    let parent = unsafe { Window::from_win32_hwnd(window.hwnd()) };
    // SAFETY: the content view lives as long as the window, which outlives the GUI.
    #[cfg(target_os = "macos")]
    let parent = match window.view() {
        Ok(view) => unsafe { Window::from_cocoa_nsview(view) },
        Err(error) => {
            gui.destroy(&handle);

            return Err(error);
        }
    };
    // SAFETY: the window outlives the GUI: `close` destroys the GUI before
    // it drops the window, and the editor is closed before the instance goes.
    if let Err(error) = unsafe { gui.set_parent(&handle, parent) } {
        gui.destroy(&handle);

        return Err(format!("the plugin could not attach its editor: {error}"));
    }

    // clap-juce-extensions on macOS (Odin 2) answers `show` false while drawing; elsewhere a refused show is an error.
    if let Err(error) = gui.show(&handle) {
        if cfg!(target_os = "macos") {
            eprintln!("nodaw-plugin-host: the plugin's embedded editor did not confirm show ({error}); it stays attached");
        } else {
            gui.destroy(&handle);

            return Err(format!("the plugin could not show its editor: {error}"));
        }
    }

    Ok(Editor {
        floating: false,
        window: Some(window),
    })
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn embedded(
    _instance: &mut PluginInstance<SidecarHost>,
    _gui: &PluginGui,
    _api: GuiApiType<'static>,
    _title: &CString,
) -> Result<Editor, String> {
    Err("this plugin's editor cannot float, and embedding is supported on Linux, macOS and Windows only".into())
}

pub fn close(instance: &mut PluginInstance<SidecarHost>, _editor: Editor) {
    if let Ok(gui) = gui(instance) {
        let handle = instance.plugin_handle();

        let _ = gui.hide(&handle);
        gui.destroy(&handle);
    }
}

pub fn service(instance: &mut PluginInstance<SidecarHost>, editor: &mut Editor) -> EditorEvent {
    let (closed, resize) = instance.access_shared_handler(|shared| {
        (
            shared.gui_closed.swap(false, Ordering::AcqRel),
            shared.gui_resize.swap(0, Ordering::AcqRel),
        )
    });

    if closed {
        return EditorEvent::Closed;
    }

    #[cfg(windows)]
    if editor.window.is_none() {
        crate::window::pump();
    }

    #[cfg(any(target_os = "linux", target_os = "macos", windows))]
    if let Some(window) = editor.window.as_ref() {
        if resize != 0 {
            let size = GuiSize::unpack_from_u64(resize);

            window.resize(crate::window::WindowSize {
                width: size.width,
                height: size.height,
            });
        }

        for event in window.poll() {
            match event {
                crate::window::WindowEvent::Closed => return EditorEvent::Closed,
                crate::window::WindowEvent::Resized(size) => resized(instance, window, size),
            }
        }
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
    let _ = (resize, &editor);

    EditorEvent::Open
}

#[cfg(unix)]
pub fn serve_fds(instance: &mut PluginInstance<SidecarHost>) {
    use clack_extensions::posix_fd::{FdFlags, PluginPosixFd};
    use rustix::event::{poll, PollFd, PollFlags};
    use std::os::fd::BorrowedFd;

    let fds = instance.access_handler(|main| main.fds());

    if fds.is_empty() {
        return;
    }

    let handle = instance.plugin_handle();
    let Some(extension) = handle.get_extension::<PluginPosixFd>() else {
        return;
    };
    let wanted = |flags: FdFlags| {
        let mut events = PollFlags::empty();

        events.set(PollFlags::IN, flags.contains(FdFlags::READ));
        events.set(PollFlags::OUT, flags.contains(FdFlags::WRITE));
        events
    };
    // SAFETY: the plugin keeps a registered descriptor open until it
    // unregisters it, and the borrow lasts only for this poll.
    let mut polled: Vec<PollFd> = fds
        .iter()
        .map(|(fd, flags)| {
            PollFd::from_borrowed_fd(unsafe { BorrowedFd::borrow_raw(*fd) }, wanted(*flags))
        })
        .collect();

    if poll(&mut polled, Some(&rustix::time::Timespec::default())).unwrap_or(0) == 0 {
        return;
    }

    let ready: Vec<(i32, FdFlags)> = polled
        .iter()
        .zip(&fds)
        .filter_map(|(entry, (fd, _))| {
            let events = entry.revents();
            let mut flags = FdFlags::empty();

            flags.set(FdFlags::READ, events.contains(PollFlags::IN));
            flags.set(FdFlags::WRITE, events.contains(PollFlags::OUT));
            flags.set(
                FdFlags::ERROR,
                events.intersects(PollFlags::ERR | PollFlags::HUP),
            );
            (!flags.is_empty()).then_some((*fd, flags))
        })
        .collect();

    for (fd, flags) in ready {
        extension.on_fd(&handle, fd, flags);
    }
}

#[cfg(any(target_os = "linux", target_os = "macos", windows))]
fn resized(
    instance: &mut PluginInstance<SidecarHost>,
    window: &crate::window::HostWindow,
    size: crate::window::WindowSize,
) {
    let size = GuiSize {
        width: size.width,
        height: size.height,
    };
    let Ok(gui) = gui(instance) else {
        return;
    };
    let handle = instance.plugin_handle();

    if !gui.can_resize(&handle) {
        return;
    }

    let adjusted = gui.adjust_size(&handle, size).unwrap_or(size);

    if gui.set_size(&handle, adjusted).is_ok() && adjusted != size {
        window.resize(crate::window::WindowSize {
            width: adjusted.width,
            height: adjusted.height,
        });
    }
}
