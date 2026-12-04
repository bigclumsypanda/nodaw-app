// Fixed capacity: the audio thread must not allocate. Older entries stay, newer ones are dropped.
pub const MAX_DIAGNOSTICS: usize = 256;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DiagnosticKind {
    NonFinite,
    CeilingEngaged,
    EffectSubstituted,
    InstrumentSubstituted,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Diagnostic {
    pub frame: u64,
    pub kind: DiagnosticKind,
    pub track: Option<u16>,
}

pub struct Diagnostics {
    entries: Vec<Diagnostic>,
    dropped: u64,
}

impl Default for Diagnostics {
    fn default() -> Self {
        Self::new()
    }
}

impl Diagnostics {
    pub fn new() -> Self {
        Self {
            entries: Vec::with_capacity(MAX_DIAGNOSTICS),
            dropped: 0,
        }
    }

    pub fn push(&mut self, frame: u64, kind: DiagnosticKind, track: Option<u16>) {
        if self.entries.len() < MAX_DIAGNOSTICS {
            self.entries.push(Diagnostic { frame, kind, track });
        } else {
            self.dropped = self.dropped.saturating_add(1);
        }
    }

    pub fn entries(&self) -> &[Diagnostic] {
        &self.entries
    }

    pub fn dropped(&self) -> u64 {
        self.dropped
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.dropped = 0;
    }
}
