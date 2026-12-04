use std::io::Write;

pub fn finish(code: i32) -> ! {
    #[cfg(target_os = "linux")]
    stop_web_processes();

    terminate(code)
}

// Skips exit handlers: exit() runs sfizz's C++ destructors and ONNX Runtime's release while threads still use them.
fn terminate(code: i32) -> ! {
    let _ = std::io::stdout().flush();
    let _ = std::io::stderr().flush();

    #[cfg(unix)]
    {
        // SAFETY: `fflush(NULL)` flushes every C stream; `_exit` ends the
        // process at once and is always safe to call.
        unsafe {
            libc::fflush(std::ptr::null_mut());
            libc::_exit(code)
        }
    }

    #[cfg(not(unix))]
    std::process::exit(code)
}

// `comm` keeps 15 bytes, so WebKit's web process name is cut to this.
#[cfg(target_os = "linux")]
const WEB_PROCESS: &str = "WebKitWebProces";

#[cfg(any(target_os = "linux", test))]
#[derive(Clone, Debug, PartialEq, Eq)]
struct ProcessEntry {
    pid: i32,
    parent: i32,
    name: String,
}

// WebKit's web processes abort at exit (Skia EGL teardown after Mesa freed the display), so they are killed first.
#[cfg(target_os = "linux")]
fn stop_web_processes() {
    stop_descendants(WEB_PROCESS);
}

#[cfg(target_os = "linux")]
fn stop_descendants(name: &str) {
    // SAFETY: `getpid` cannot fail.
    let own = unsafe { libc::getpid() };
    let targets = web_processes(own, &processes(), name);

    for entry in &targets {
        // SAFETY: plain signal to a process found under this app's tree.
        unsafe {
            libc::kill(entry.pid, libc::SIGKILL);
        }
    }

    for entry in targets.iter().filter(|entry| entry.parent == own) {
        let mut status = 0;

        // SAFETY: `entry.pid` is our child; waiting for it after SIGKILL returns at once.
        unsafe {
            libc::waitpid(entry.pid, &mut status, 0);
        }
    }
}

#[cfg(target_os = "linux")]
fn processes() -> Vec<ProcessEntry> {
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return Vec::new();
    };

    entries
        .flatten()
        .filter_map(|entry| entry.file_name().to_str()?.parse::<i32>().ok())
        .filter_map(|pid| {
            let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;

            parse_stat(pid, &stat)
        })
        .collect()
}

// `pid (name) state ppid …`: the name may hold spaces and parentheses, so it runs to the last `)`.
#[cfg(any(target_os = "linux", test))]
fn parse_stat(pid: i32, stat: &str) -> Option<ProcessEntry> {
    let open = stat.find('(')?;
    let close = stat.rfind(')')?;
    let name = stat.get(open + 1..close)?.to_string();
    let parent = stat
        .get(close + 1..)?
        .split_whitespace()
        .nth(1)?
        .parse()
        .ok()?;

    Some(ProcessEntry { pid, parent, name })
}

#[cfg(any(target_os = "linux", test))]
fn web_processes(root: i32, all: &[ProcessEntry], name: &str) -> Vec<ProcessEntry> {
    let mut tree = vec![root];
    let mut found = Vec::new();
    let mut index = 0;

    while index < tree.len() {
        let parent = tree[index];

        for entry in all
            .iter()
            .filter(|entry| entry.parent == parent && entry.pid != root)
        {
            if !tree.contains(&entry.pid) {
                tree.push(entry.pid);

                if entry.name == name {
                    found.push(entry.clone());
                }
            }
        }

        index += 1;
    }

    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(pid: i32, parent: i32, name: &str) -> ProcessEntry {
        ProcessEntry {
            pid,
            parent,
            name: name.to_string(),
        }
    }

    #[test]
    fn finds_the_web_processes_under_the_app_only() {
        let all = [
            entry(10, 1, "nodaw"),
            entry(11, 10, "WebKitWebProces"),
            entry(12, 10, "WebKitNetworkPr"),
            entry(13, 10, "bwrap"),
            entry(14, 13, "WebKitWebProces"),
            entry(20, 1, "WebKitWebProces"),
            entry(21, 20, "WebKitWebProces"),
        ];
        let found: Vec<i32> = web_processes(10, &all, "WebKitWebProces")
            .iter()
            .map(|entry| entry.pid)
            .collect();

        assert_eq!(found, vec![11, 14]);
    }

    #[test]
    fn reads_names_with_spaces_and_parentheses() {
        let stat = "4242 (Web (Content) 1) S 4200 4242 4242 0 -1 4194560";

        assert_eq!(
            parse_stat(4242, stat),
            Some(entry(4242, 4200, "Web (Content) 1"))
        );
    }

    #[cfg(unix)]
    #[test]
    fn terminate_runs_no_exit_handler() {
        extern "C" fn handler() {
            // SAFETY: async-signal-safe exit with a status the parent rejects.
            unsafe { libc::_exit(3) }
        }

        // SAFETY: the child only registers a handler and leaves through `_exit`.
        let child = unsafe { libc::fork() };

        assert!(child >= 0, "fork failed");

        if child == 0 {
            // SAFETY: registering a plain C handler in the forked child.
            unsafe {
                libc::atexit(handler);
            }

            terminate(0);
        }

        let mut status = 0;

        // SAFETY: waiting for the child forked above.
        unsafe {
            libc::waitpid(child, &mut status, 0);
        }

        assert!(libc::WIFEXITED(status), "the child ended by a signal");
        assert_eq!(libc::WEXITSTATUS(status), 0, "an exit handler ran");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn stops_and_reaps_a_named_child_process() {
        let child = std::process::Command::new("sleep")
            .arg("30")
            .spawn()
            .expect("sleep starts");
        let pid = child.id() as i32;

        stop_descendants("sleep");

        // SAFETY: probing a pid we owned; ECHILD once it was reaped.
        let waited = unsafe { libc::waitpid(pid, std::ptr::null_mut(), libc::WNOHANG) };

        assert_eq!(waited, -1);
        std::mem::forget(child);
    }
}
