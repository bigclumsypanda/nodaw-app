use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use sha2::{Digest, Sha256};

pub const MAX_STATE_BYTES: usize = 12 * 1024 * 1024;
const MAX_TOTAL_BYTES: usize = 256 * 1024 * 1024;

#[derive(Default)]
pub struct StateLibrary {
    states: Mutex<HashMap<String, Arc<Vec<u8>>>>,
}

impl StateLibrary {
    pub fn register(&self, sha256: &str, bytes: Vec<u8>) -> Result<(), String> {
        if bytes.len() > MAX_STATE_BYTES {
            return Err(format!("a plugin state is at most {MAX_STATE_BYTES} bytes"));
        }

        if hash(&bytes) != sha256 {
            return Err(format!("plugin state {sha256} does not match its content"));
        }

        let mut states = self.states.lock().expect("plugin states");
        let held: usize = states.values().map(|state| state.len()).sum();

        if !states.contains_key(sha256) && held + bytes.len() > MAX_TOTAL_BYTES {
            return Err("plugin states would hold more than 256 MiB".into());
        }

        states.insert(sha256.to_string(), Arc::new(bytes));

        Ok(())
    }

    pub fn get(&self, sha256: &str) -> Option<Arc<Vec<u8>>> {
        self.states
            .lock()
            .expect("plugin states")
            .get(sha256)
            .cloned()
    }

    pub fn clear(&self) {
        self.states.lock().expect("plugin states").clear();
    }
}

pub fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
