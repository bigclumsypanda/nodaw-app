pub const NOTE_SLOTS: usize = 512;

#[derive(Clone, Copy)]
pub struct Held {
    pub nodaw: u64,
    pub clap: i32,
    pub key: i16,
    pub velocity: f64,
    pub channel: i16,
    confirmed: bool,
}

pub struct NoteTable {
    held: Vec<Held>,
    next: i32,
}

impl NoteTable {
    pub fn new() -> Self {
        Self {
            held: Vec::with_capacity(NOTE_SLOTS),
            next: 0,
        }
    }

    pub fn start(&mut self, nodaw: u64, key: i16, velocity: f64, channel: i16) -> Option<i32> {
        if let Some(held) = self.held.iter_mut().find(|held| held.nodaw == nodaw) {
            held.key = key;
            held.velocity = velocity;
            held.channel = channel;
            held.confirmed = true;

            return Some(held.clap);
        }

        if self.held.len() == NOTE_SLOTS {
            return None;
        }

        let clap = self.free_id();

        self.held.push(Held {
            nodaw,
            clap,
            key,
            velocity,
            channel,
            confirmed: true,
        });

        Some(clap)
    }

    pub fn end(&mut self, nodaw: u64) -> Option<Held> {
        let index = self.held.iter().position(|held| held.nodaw == nodaw)?;

        Some(self.held.swap_remove(index))
    }

    pub fn unconfirm_all(&mut self) {
        self.held.iter_mut().for_each(|held| held.confirmed = false);
    }

    pub fn confirm(&mut self, nodaw: u64) -> bool {
        match self.held.iter_mut().find(|held| held.nodaw == nodaw) {
            Some(held) => {
                held.confirmed = true;

                true
            }
            None => false,
        }
    }

    pub fn release_unconfirmed(&mut self, mut released: impl FnMut(Held)) {
        let mut index = 0;

        while index < self.held.len() {
            if self.held[index].confirmed {
                index += 1;

                continue;
            }

            released(self.held.swap_remove(index));
        }
    }

    pub fn clear(&mut self) {
        self.held.clear();
    }

    pub fn held(&self) -> &[Held] {
        &self.held
    }

    fn free_id(&mut self) -> i32 {
        loop {
            let candidate = self.next;

            self.next = if self.next == i32::MAX {
                0
            } else {
                self.next + 1
            };

            if self.held.iter().all(|held| held.clap != candidate) {
                return candidate;
            }
        }
    }
}
