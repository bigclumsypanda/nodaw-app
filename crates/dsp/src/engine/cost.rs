pub type CostClock = fn() -> u64;

pub struct TrackCost {
    clock: Option<CostClock>,
    probe: usize,
    hundredths: Vec<u32>,
}

impl TrackCost {
    pub fn new(tracks: usize) -> Self {
        Self {
            clock: None,
            probe: 0,
            hundredths: vec![0; tracks],
        }
    }

    pub fn set_clock(&mut self, clock: Option<CostClock>) {
        self.clock = clock;
    }

    pub fn begin(&self, track: usize) -> Option<u64> {
        let clock = self.clock?;

        (track == self.probe).then(clock)
    }

    pub fn end(&mut self, track: usize, started: u64, frames: usize, sample_rate: f32) {
        let (Some(clock), Some(slot)) = (self.clock, self.hundredths.get_mut(track)) else {
            return;
        };
        let elapsed = clock().saturating_sub(started) as f64;
        let budget = frames.max(1) as f64 / sample_rate as f64 * 1e9;
        let hundredths = (elapsed / budget * 10_000.0).min(u32::MAX as f64) as u32;

        *slot = ((*slot as u64 * 7 + hundredths as u64 + 4) / 8) as u32;
    }

    pub fn advance(&mut self) {
        if !self.hundredths.is_empty() {
            self.probe = (self.probe + 1) % self.hundredths.len();
        }
    }

    pub fn hundredths(&self) -> &[u32] {
        &self.hundredths
    }
}
