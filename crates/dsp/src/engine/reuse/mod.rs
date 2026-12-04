mod shared;

use std::sync::{Arc, Mutex, Weak};

use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, InstrumentFactory};

use shared::{SharedCell, SharedInstrument};

const SHARED_KINDS: [&str; 5] = [
    crate::clip::CLIP,
    crate::sampler::SFIZZ,
    crate::sampler::SAMPLER,
    crate::soundfont::SOUNDFONT,
    crate::drums::kit::KIT,
];

struct PoolEntry {
    key: String,
    cell: Weak<SharedCell>,
}

#[derive(Default)]
pub struct InstrumentPool {
    entries: Mutex<Vec<PoolEntry>>,
}

impl InstrumentPool {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn factory(
        self: &Arc<Self>,
        inner: Arc<dyn InstrumentFactory>,
    ) -> Arc<dyn InstrumentFactory> {
        Arc::new(ReusingFactory {
            pool: Arc::clone(self),
            inner,
            claimed: Mutex::new(Vec::new()),
        })
    }

    pub fn forget(&self) {
        self.entries.lock().expect("instrument pool").clear();
    }

    pub fn live(&self) -> usize {
        let mut entries = self.entries.lock().expect("instrument pool");

        entries.retain(|entry| entry.cell.strong_count() > 0);
        entries.len()
    }

    fn adopt(&self, key: &str, claimed: &mut Vec<usize>) -> Option<Arc<SharedCell>> {
        let mut entries = self.entries.lock().expect("instrument pool");

        entries.retain(|entry| entry.cell.strong_count() > 0);

        let cell = entries
            .iter()
            .filter(|entry| entry.key == key)
            .filter_map(|entry| entry.cell.upgrade())
            .find(|cell| !claimed.contains(&address(cell)))?;

        claimed.push(address(&cell));

        Some(cell)
    }

    fn register(&self, key: String, cell: &Arc<SharedCell>) {
        self.entries
            .lock()
            .expect("instrument pool")
            .push(PoolEntry {
                key,
                cell: Arc::downgrade(cell),
            });
    }
}

struct ReusingFactory {
    pool: Arc<InstrumentPool>,
    inner: Arc<dyn InstrumentFactory>,
    claimed: Mutex<Vec<usize>>,
}

fn address(cell: &Arc<SharedCell>) -> usize {
    Arc::as_ptr(cell) as usize
}

impl InstrumentFactory for ReusingFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if !SHARED_KINDS.contains(&plan.kind.as_str()) {
            return self.inner.create(plan, sample_rate);
        }

        let key = format!(
            "{}|{}|{}|{}",
            plan.kind,
            plan.gain_db.to_bits(),
            sample_rate.to_bits(),
            plan.params
        );
        let mut claimed = self.claimed.lock().expect("claimed instruments");

        if let Some(cell) = self.pool.adopt(&key, &mut claimed) {
            return Ok(Box::new(SharedInstrument::adopting(cell)));
        }

        let cell = Arc::new(SharedCell::new(self.inner.create(plan, sample_rate)?));

        self.pool.register(key, &cell);
        claimed.push(address(&cell));

        Ok(Box::new(SharedInstrument::owning(cell)))
    }
}

#[cfg(test)]
mod tests;
