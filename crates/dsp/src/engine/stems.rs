pub trait StemSink {
    fn track_stem(&mut self, track: usize, start: u64, samples: &[f32]);
    fn bus_stem(&mut self, bus: usize, start: u64, samples: &[f32]);
    fn master_input(&mut self, start: u64, samples: &[f32]);
}
