pub const SPECTRUM_TAP_FRAMES: usize = 4096;

pub struct SpectrumTap {
    target: Option<(u16, u16)>,
    pre: Vec<f32>,
    post: Vec<f32>,
    write: usize,
    written: u64,
}

impl Default for SpectrumTap {
    fn default() -> Self {
        Self::new()
    }
}

impl SpectrumTap {
    pub fn new() -> Self {
        Self {
            target: None,
            pre: vec![0.0; SPECTRUM_TAP_FRAMES],
            post: vec![0.0; SPECTRUM_TAP_FRAMES],
            write: 0,
            written: 0,
        }
    }

    pub fn set_target(&mut self, target: Option<(u16, u16)>) {
        if self.target == target {
            return;
        }

        self.target = target;
        self.pre.fill(0.0);
        self.post.fill(0.0);
        self.write = 0;
        self.written = 0;
    }

    pub fn target(&self) -> Option<(u16, u16)> {
        self.target
    }

    pub(crate) fn slot_on(&self, track: usize) -> Option<usize> {
        self.target
            .filter(|(tapped, _)| *tapped as usize == track)
            .map(|(_, slot)| slot as usize)
    }

    pub fn push(&mut self, input: &[f32], output: &[f32], frames: usize) {
        for index in 0..frames {
            self.pre[self.write] = (input[index * 2] + input[index * 2 + 1]) * 0.5;
            self.post[self.write] = (output[index * 2] + output[index * 2 + 1]) * 0.5;
            self.write = (self.write + 1) % SPECTRUM_TAP_FRAMES;
        }

        self.written += frames as u64;
    }

    pub fn pre(&self) -> &[f32] {
        &self.pre
    }

    pub fn post(&self) -> &[f32] {
        &self.post
    }

    pub fn write(&self) -> usize {
        self.write
    }

    pub fn written(&self) -> u64 {
        self.written
    }
}
