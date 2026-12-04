#![cfg_attr(windows, windows_subsystem = "windows")]

mod audio;
mod clap_plugin;
mod editor;
mod events;
mod handlers;
mod held_keys;
mod hosted;
mod instance;
mod log_queue;
mod main_loop;
mod module_pin;
mod param_cookies;
mod preset_files;
mod realtime;
mod scan;
mod session;
mod vendor_presets;
mod vst3;
#[cfg(target_os = "linux")]
mod window;
#[cfg(windows)]
#[path = "window_win32.rs"]
mod window;
#[cfg(target_os = "macos")]
#[path = "window_cocoa.rs"]
mod window;

#[global_allocator]
static ALLOCATOR: realtime::CountingAllocator = realtime::CountingAllocator;

fn main() {
    quiet_system_errors();

    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("scan") if args.len() == 2 => {
            let mut out = protocol_output();

            scan::scan(std::path::Path::new(&args[1]))
                .and_then(|report| {
                    serde_json::to_string(&report).map_err(|error| error.to_string())
                })
                .map(|text| {
                    use std::io::Write as _;

                    let _ = writeln!(out, "{text}");
                    let _ = out.flush();
                })
        }
        Some("version") => serde_json::to_string(
            &nodaw_plugin_ipc::process::HelperVersion::current(env!("CARGO_PKG_VERSION")),
        )
        .map(|text| println!("{text}"))
        .map_err(|error| error.to_string()),
        Some("run") => {
            exit_with_parent();
            session::run(protocol_output())
        }
        _ => Err("usage: nodaw-plugin-host scan <file.clap> | run | version".into()),
    };

    if let Err(message) = result {
        eprintln!("nodaw-plugin-host: {message}");
        finish(1);
    }

    finish(0);
}

// Exit at once, no module unload or static destructors: plugin shutdown threads crashed the helper; Windows `_exit` runs DLL detach.
pub(crate) fn finish(code: i32) -> ! {
    use std::io::Write as _;

    let _ = std::io::stdout().flush();
    let _ = std::io::stderr().flush();

    end_process(code)
}

#[cfg(unix)]
fn end_process(code: i32) -> ! {
    extern "C" {
        fn _exit(code: i32) -> !;
    }

    // SAFETY: `_exit` only ends the process; every output was flushed.
    unsafe { _exit(code) }
}

#[cfg(windows)]
fn end_process(code: i32) -> ! {
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};

    // SAFETY: ends this process; every output was flushed.
    unsafe {
        TerminateProcess(GetCurrentProcess(), code as u32);
    }

    std::process::abort()
}

#[cfg(not(any(unix, windows)))]
fn end_process(code: i32) -> ! {
    std::process::exit(code)
}

// Plugins print to stdout freely, which would corrupt the JSON lines: the protocol keeps a private descriptor.
#[cfg(unix)]
fn protocol_output() -> Box<dyn std::io::Write> {
    use std::os::fd::AsFd as _;

    let stdout = std::io::stdout();
    let private = rustix::io::fcntl_dupfd_cloexec(stdout.as_fd(), 3);
    let Ok(private) = private else {
        return Box::new(stdout);
    };

    if rustix::stdio::dup2_stdout(std::io::stderr().as_fd()).is_err() {
        return Box::new(stdout);
    }

    Box::new(std::io::LineWriter::new(std::fs::File::from(private)))
}

// Windows: redirect before any plugin loads; a plugin with its own static C runtime reads the stdout handle when it loads.
#[cfg(windows)]
fn protocol_output() -> Box<dyn std::io::Write> {
    use std::os::windows::io::FromRawHandle as _;
    use windows_sys::Win32::Foundation::{DuplicateHandle, DUPLICATE_SAME_ACCESS, HANDLE};
    use windows_sys::Win32::System::Console::{
        GetStdHandle, SetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE,
    };
    use windows_sys::Win32::System::Threading::GetCurrentProcess;

    extern "C" {
        fn _dup2(from: i32, to: i32) -> i32;
    }

    // SAFETY: plain Win32 calls on this process's own standard handles; the
    // duplicate is owned by the returned file alone.
    unsafe {
        let stdout = GetStdHandle(STD_OUTPUT_HANDLE);
        let stderr = GetStdHandle(STD_ERROR_HANDLE);
        let process = GetCurrentProcess();
        let mut private: HANDLE = std::ptr::null_mut();

        if stdout.is_null()
            || DuplicateHandle(
                process,
                stdout,
                process,
                &mut private,
                0,
                0,
                DUPLICATE_SAME_ACCESS,
            ) == 0
        {
            return Box::new(std::io::stdout());
        }

        if !stderr.is_null() {
            SetStdHandle(STD_OUTPUT_HANDLE, stderr);
            _dup2(2, 1);
        }

        Box::new(std::io::LineWriter::new(std::fs::File::from_raw_handle(
            private,
        )))
    }
}

#[cfg(not(any(unix, windows)))]
fn protocol_output() -> Box<dyn std::io::Write> {
    Box::new(std::io::stdout())
}

// Windows: no system dialog may hold the helper (Error Reporting, the loader's missing-DLL box hung scans until timeout).
#[cfg(windows)]
fn quiet_system_errors() {
    use windows_sys::Win32::System::Diagnostics::Debug::{
        SetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX, SEM_NOOPENFILEERRORBOX,
    };

    // SAFETY: sets this process's error mode only.
    unsafe {
        SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    }
}

#[cfg(not(windows))]
fn quiet_system_errors() {}

#[cfg(target_os = "linux")]
fn exit_with_parent() {
    let _ = rustix::process::set_parent_process_death_signal(Some(rustix::process::Signal::KILL));
}

#[cfg(not(target_os = "linux"))]
fn exit_with_parent() {}
