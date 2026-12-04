use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use nodaw_dsp::offline_progress::{progress_scope, ProgressReading, RenderProgress};
use serde::Serialize;
use tauri::Emitter as _;

const EXPORT_PROGRESS_EVENT: &str = "export://progress";
const TICK: Duration = Duration::from_millis(120);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportProgressPayload {
    pass: u64,
    done: u64,
    total: u64,
}

pub fn reporting<T>(app: &tauri::AppHandle, work: impl FnOnce() -> T) -> T {
    let progress = Arc::new(RenderProgress::new());
    let stop = Arc::new(AtomicBool::new(false));
    let ticker = spawn_ticker(app.clone(), Arc::clone(&progress), Arc::clone(&stop));
    let result = {
        let _scope = progress_scope(&progress);

        work()
    };

    stop.store(true, Ordering::Relaxed);

    if let Some(ticker) = ticker {
        ticker.thread().unpark();
        let _ = ticker.join();
    }

    result
}

fn spawn_ticker(
    app: tauri::AppHandle,
    progress: Arc<RenderProgress>,
    stop: Arc<AtomicBool>,
) -> Option<std::thread::JoinHandle<()>> {
    std::thread::Builder::new()
        .name("nodaw-export-progress".into())
        .spawn(move || {
            let mut last = ProgressReading::default();

            while !stop.load(Ordering::Relaxed) {
                std::thread::park_timeout(TICK);

                let reading = progress.reading();

                if reading == last || reading.pass == 0 {
                    continue;
                }

                last = reading;
                let _ = app.emit(
                    EXPORT_PROGRESS_EVENT,
                    ExportProgressPayload {
                        pass: reading.pass,
                        done: reading.done,
                        total: reading.total,
                    },
                );
            }
        })
        .ok()
}
