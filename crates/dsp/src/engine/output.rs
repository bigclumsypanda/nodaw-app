use crate::engine::Engine;

impl Engine {
    pub(super) fn finish_output(&mut self, out: &mut [f32], frame: u64) {
        let frames = out.len() / 2;

        for index in 0..frames {
            let gain = self.preview_gain.tick();
            let (left, right) = self.safety.process(
                out[index * 2] * gain,
                out[index * 2 + 1] * gain,
                &mut self.diagnostics,
                frame + index as u64,
                None,
            );
            out[index * 2] = left;
            out[index * 2 + 1] = right;
        }
    }
}
