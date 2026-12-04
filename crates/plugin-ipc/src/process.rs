use std::path::Path;
use std::process::{Command as Process, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::ring::PROTOCOL_VERSION;

pub const ENV_ALLOWLIST: &[&str] = &[
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "LANG",
    "LANGUAGE",
    "TZ",
    "TMPDIR",
    "DISPLAY",
    "WAYLAND_DISPLAY",
    "XAUTHORITY",
    "XDG_RUNTIME_DIR",
    "XDG_DATA_HOME",
    "XDG_CONFIG_HOME",
    "XDG_CACHE_HOME",
    "XDG_STATE_HOME",
    "XDG_DATA_DIRS",
    "XDG_CONFIG_DIRS",
    "XDG_SESSION_TYPE",
    "XDG_CURRENT_DESKTOP",
    "DBUS_SESSION_BUS_ADDRESS",
    "GDK_SCALE",
    "GDK_DPI_SCALE",
    "QT_SCALE_FACTOR",
    "XCURSOR_SIZE",
    "XCURSOR_THEME",
    "SystemRoot",
    "windir",
    "SystemDrive",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "USERNAME",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "PROGRAMDATA",
    "ALLUSERSPROFILE",
    "PUBLIC",
    "COMPUTERNAME",
    "USERDOMAIN",
    "OS",
    "ProgramFiles",
    "ProgramFiles(x86)",
    "ProgramW6432",
    "CommonProgramFiles",
    "CommonProgramFiles(x86)",
    "CommonProgramW6432",
    "PATHEXT",
    "ComSpec",
    "NUMBER_OF_PROCESSORS",
    "PROCESSOR_ARCHITECTURE",
];

#[cfg(target_os = "linux")]
pub const WINE_ALLOWLIST: &[&str] = &[
    "WINEPREFIX",
    "WINELOADER",
    "WINEDEBUG",
    "WINEFSYNC",
    "WINEESYNC",
    "WINEDLLOVERRIDES",
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HelperVersion {
    pub version: String,
    pub protocol: u32,
}

impl HelperVersion {
    pub fn current(version: &str) -> Self {
        Self {
            version: version.into(),
            protocol: PROTOCOL_VERSION,
        }
    }
}

fn kept(name: &str) -> bool {
    let listed = if cfg!(windows) {
        ENV_ALLOWLIST
            .iter()
            .any(|kept| kept.eq_ignore_ascii_case(name))
    } else {
        ENV_ALLOWLIST.contains(&name)
    };

    listed || name.starts_with("LC_") || wine(name)
}

#[cfg(target_os = "linux")]
fn wine(name: &str) -> bool {
    WINE_ALLOWLIST.contains(&name) || name.starts_with("YABRIDGE_")
}

#[cfg(not(target_os = "linux"))]
fn wine(_name: &str) -> bool {
    false
}

pub fn helper_process(binary: &Path) -> Process {
    let mut command = Process::new(binary);

    command
        .env_clear()
        .envs(std::env::vars_os().filter(|(name, _)| name.to_str().is_some_and(kept)))
        .current_dir(std::env::temp_dir());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        command.creation_flags(CREATE_NO_WINDOW);
    }

    command
}

pub fn contain(child: &std::process::Child) {
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;

        if let Some(job) = job() {
            // SAFETY: both handles are valid; a failure leaves the helper to its stdin.
            unsafe {
                AssignProcessToJobObject(job as _, child.as_raw_handle() as _);
            }
        }
    }

    #[cfg(not(windows))]
    let _ = child;
}

pub fn helpers_cpu_time() -> Option<std::time::Duration> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::JobObjects::{
            JobObjectBasicAccountingInformation, QueryInformationJobObject,
            JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,
        };

        let job = job()?;
        // SAFETY: a plain query into a zeroed struct of the size passed.
        let info = unsafe {
            let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = std::mem::zeroed();

            (QueryInformationJobObject(
                job as _,
                JobObjectBasicAccountingInformation,
                std::ptr::from_mut(&mut info).cast(),
                std::mem::size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                std::ptr::null_mut(),
            ) != 0)
                .then_some(info)
        }?;
        let ticks = info.TotalUserTime.max(0) as u64 + info.TotalKernelTime.max(0) as u64;

        Some(std::time::Duration::from_nanos(ticks * 100))
    }

    #[cfg(not(windows))]
    None
}

#[cfg(windows)]
fn job() -> Option<isize> {
    use std::sync::OnceLock;
    use windows_sys::Win32::System::JobObjects::{
        CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    static JOB: OnceLock<Option<isize>> = OnceLock::new();

    *JOB.get_or_init(|| {
        // SAFETY: an unnamed job with default security; the limits are plain data.
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());

            if job.is_null() {
                return None;
            }

            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();

            limits.BasicLimitInformation.LimitFlags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;

            let set = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&limits).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );

            (set != 0).then_some(job as isize)
        }
    })
}

pub fn helper_process_for(binary: &Path, plugin_file: &Path) -> Process {
    let mut command = helper_process(binary);

    if crate::timeouts::is_yabridge(plugin_file) {
        command.env("DBUS_SESSION_BUS_ADDRESS", NO_BUS);
    }

    command
}

const NO_BUS: &str = "unix:path=/nonexistent/nodaw-no-session-bus";

pub fn helper_version(binary: &Path, timeout: Duration) -> Result<HelperVersion, String> {
    let mut child = helper_process(binary)
        .arg("version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("cannot start the plugin host helper: {error}"))?;
    let started = Instant::now();

    loop {
        if child
            .try_wait()
            .map_err(|error| error.to_string())?
            .is_some()
        {
            break;
        }

        if started.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();

            return Err("the plugin host helper did not answer its version".into());
        }

        std::thread::sleep(Duration::from_millis(10));
    }

    let mut text = String::new();

    std::io::Read::read_to_string(
        child
            .stdout
            .as_mut()
            .ok_or("the plugin host helper has no output")?,
        &mut text,
    )
    .map_err(|error| error.to_string())?;

    serde_json::from_str(text.trim())
        .map_err(|_| "the plugin host helper did not report a version".into())
}

pub fn check_helper(binary: &Path, timeout: Duration) -> Result<HelperVersion, String> {
    let version = helper_version(binary, timeout)?;

    if version.protocol != PROTOCOL_VERSION {
        return Err(format!(
            "the plugin host helper {} speaks protocol {}, this app needs {}; reinstall NoDAW",
            version.version, version.protocol, PROTOCOL_VERSION
        ));
    }

    Ok(version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_helper_gets_only_allowlisted_variables_and_the_temporary_folder() {
        let command = helper_process(Path::new("/bin/true"));
        let names: Vec<String> = command
            .get_envs()
            .map(|(name, _)| name.to_string_lossy().into_owned())
            .collect();

        assert!(names.iter().all(|name| kept(name)), "{names:?}");
        assert_eq!(
            command.get_current_dir(),
            Some(std::env::temp_dir().as_path())
        );
        assert!(
            !kept("NODAW_CLAP_PATH")
                && !kept("OPENAI_API_KEY")
                && !kept("TAURI_SIGNING_PRIVATE_KEY")
        );
        assert!(kept("LC_ALL") && kept("DISPLAY"));
        assert_eq!(kept("Path") && kept("ProgramData"), cfg!(windows));
    }

    #[test]
    fn a_yabridge_helper_gets_no_session_bus() {
        let folder = std::env::temp_dir().join(format!("nodaw-no-bus-{}", std::process::id()));
        let plugin = folder.join(".clap").join("yabridge").join("Synth.clap");

        std::fs::create_dir_all(plugin.parent().expect("parent")).expect("folder");
        std::fs::write(&plugin, b"\x7fELF").expect("plugin");

        let bus = |command: &Process| {
            command
                .get_envs()
                .find(|(name, _)| *name == "DBUS_SESSION_BUS_ADDRESS")
                .and_then(|(_, value)| value.map(|value| value.to_string_lossy().into_owned()))
        };

        assert_eq!(
            bus(&helper_process_for(Path::new("/bin/true"), &plugin)).as_deref(),
            Some(NO_BUS)
        );
        assert_ne!(
            bus(&helper_process_for(
                Path::new("/bin/true"),
                Path::new("/usr/lib/clap/Native.clap")
            ))
            .as_deref(),
            Some(NO_BUS)
        );

        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn wine_and_yabridge_variables_pass_on_linux_only() {
        let names = ["WINEPREFIX", "WINELOADER", "YABRIDGE_DEBUG_LEVEL"];

        assert!(names
            .iter()
            .all(|name| kept(name) == cfg!(target_os = "linux")));
        assert!(!kept("WINE") && !kept("YABRIDGE"));
    }
}
