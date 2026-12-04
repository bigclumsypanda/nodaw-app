use super::EngineInner;

impl EngineInner {
    pub fn meter_energy(&self) -> &[f32] {
        &self.meter_energy
    }

    pub fn meter_frames(&self) -> u64 {
        self.meter_frames
    }

    pub fn reset_meters(&mut self) {
        self.meters.fill(0.0);
        self.meter_energy.fill(0.0);
        self.meter_frames = 0;
    }

    pub fn take_gain_reduction(&mut self) -> &[f32] {
        for (track, reduction) in self.tracks.iter_mut().zip(self.gain_reduction.iter_mut()) {
            *reduction = track
                .inserts
                .iter_mut()
                .map(|insert| insert.effect.take_gain_reduction_db())
                .fold(0.0, f32::max);
        }

        &self.gain_reduction
    }
}
