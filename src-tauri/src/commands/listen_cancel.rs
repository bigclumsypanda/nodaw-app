use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Deserialize;
use tauri::State;

const MAX_RUNNING: usize = 64;
const MAX_ID_CHARS: usize = 64;

#[derive(Default)]
pub struct ListenCancels {
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl ListenCancels {
    pub fn start(&self, id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));

        if id.chars().count() > MAX_ID_CHARS {
            return flag;
        }

        if let Ok(mut running) = self.running.lock() {
            if running.len() < MAX_RUNNING {
                return running.entry(id.to_owned()).or_insert(flag).clone();
            }
        }

        flag
    }

    pub fn finish(&self, id: &str) {
        if let Ok(mut running) = self.running.lock() {
            running.remove(id);
        }
    }

    pub fn cancel(&self, id: &str) {
        if id.chars().count() > MAX_ID_CHARS {
            return;
        }

        if let Ok(mut running) = self.running.lock() {
            if running.len() < MAX_RUNNING || running.contains_key(id) {
                running
                    .entry(id.to_owned())
                    .or_insert_with(|| Arc::new(AtomicBool::new(false)))
                    .store(true, Ordering::Relaxed);
            }
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelListenRequest {
    pub cancel_id: String,
}

#[tauri::command(rename = "analysis.cancel_listen")]
pub fn analysis_cancel_listen(cancels: State<'_, ListenCancels>, request: CancelListenRequest) {
    cancels.cancel(&request.cancel_id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cancel_reaches_the_call_whether_it_comes_before_or_after_the_start() {
        let cancels = ListenCancels::default();
        let flag = cancels.start("a");

        cancels.cancel("a");
        assert!(flag.load(Ordering::Relaxed));

        cancels.cancel("b");
        assert!(cancels.start("b").load(Ordering::Relaxed));

        cancels.finish("a");
        assert!(!cancels.start("a").load(Ordering::Relaxed));
    }
}
