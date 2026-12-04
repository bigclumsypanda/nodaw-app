use nodaw_plugin_ipc::ring::MAX_BLOCK;
use vst3::Steinberg::kResultOk;
use vst3::Steinberg::Vst::IAudioProcessorTrait;

use super::Worker;
use crate::realtime::HostCode;

const MAX_TAIL_SECONDS: f64 = 10.0;
const TAIL_SILENCE: f32 = 1.0e-6;

impl Worker {
    pub(super) fn render_tail_away(&mut self) {
        let longest = (MAX_TAIL_SECONDS * self.sample_rate) as u64;
        let mut rendered = 0u64;
        let mut quiet = 0;

        while rendered < longest && quiet < 2 {
            self.queue_params();
            self.output_changes.clear();
            self.input_events.clear();
            self.output_events.clear();
            self.buffers.silence(MAX_BLOCK);
            self.buffers.clear_output_flags();

            let mut data = self.data(MAX_BLOCK, false);
            let result = {
                let _plugin = HostCode::plugin();

                // SAFETY: every pointer in `data` lives through the call.
                unsafe { self.processor.process(&mut data) }
            };

            self.forward_output_changes();

            if result != kResultOk {
                return;
            }

            let peak = self.buffers.output_peak(self.layout.main_output, MAX_BLOCK);

            quiet = if peak < TAIL_SILENCE { quiet + 1 } else { 0 };
            rendered += MAX_BLOCK as u64;
        }
    }
}
