// One long-lived thread: Linux kills an `exit_with_parent` helper when the thread that started it ends.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};

use nodaw_plugin_ipc::client::Helper;

type Job = Box<dyn FnOnce() + Send>;

static SPAWNER: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();

pub fn spawn_helper(binary: &Path, ring_dir: &Path, plugin_file: &Path) -> Result<Helper, String> {
    super::bridge::check(plugin_file)?;

    let (binary, ring_dir, plugin_file): (PathBuf, PathBuf, PathBuf) =
        (binary.into(), ring_dir.into(), plugin_file.into());
    let (reply, answer) = channel();
    let job: Job = Box::new(move || {
        let _ = reply.send(
            Helper::spawn_for(&binary, &ring_dir, &plugin_file).map_err(|error| error.to_string()),
        );
    });

    spawner()?
        .lock()
        .map_err(|_| "the helper spawner is poisoned".to_owned())?
        .send(job)
        .map_err(|_| "the helper spawner stopped".to_owned())?;

    answer
        .recv()
        .map_err(|_| "the helper spawner stopped".to_owned())?
}

fn spawner() -> Result<&'static Mutex<Sender<Job>>, String> {
    if let Some(sender) = SPAWNER.get() {
        return Ok(sender);
    }

    let (sender, jobs) = channel::<Job>();

    std::thread::Builder::new()
        .name("plugin-spawner".into())
        .spawn(move || {
            for job in jobs {
                job();
            }
        })
        .map_err(|error| format!("cannot start the helper spawner: {error}"))?;

    Ok(SPAWNER.get_or_init(|| Mutex::new(sender)))
}
