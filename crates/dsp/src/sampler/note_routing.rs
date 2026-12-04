pub const NOTE_ROUTING_CAPACITY: usize = 256;

pub struct NoteRouting {
    entries: [(u64, u8); NOTE_ROUTING_CAPACITY],
    len: usize,
}

impl Default for NoteRouting {
    fn default() -> Self {
        Self {
            entries: [(0, 0); NOTE_ROUTING_CAPACITY],
            len: 0,
        }
    }
}

impl NoteRouting {
    pub fn insert(&mut self, id: u64, layer: u8) {
        if let Some(entry) = self.entries[..self.len]
            .iter_mut()
            .find(|entry| entry.0 == id)
        {
            entry.1 = layer;

            return;
        }

        if self.len == NOTE_ROUTING_CAPACITY {
            return;
        }

        self.entries[self.len] = (id, layer);
        self.len += 1;
    }

    pub fn take(&mut self, id: u64) -> Option<u8> {
        let index = self.entries[..self.len]
            .iter()
            .position(|entry| entry.0 == id)?;
        let layer = self.entries[index].1;

        self.len -= 1;
        self.entries[index] = self.entries[self.len];

        Some(layer)
    }

    pub fn clear(&mut self) {
        self.len = 0;
    }

    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_note_releases_in_the_layer_it_started_in() {
        let mut routing = NoteRouting::default();

        routing.insert(7, 2);
        routing.insert(8, 0);

        assert_eq!(routing.take(7), Some(2));
        assert_eq!(routing.take(7), None);
        assert_eq!(routing.take(8), Some(0));
        assert!(routing.is_empty());
    }

    #[test]
    fn a_full_table_forgets_new_notes_instead_of_overwriting_held_ones() {
        let mut routing = NoteRouting::default();

        for id in 0..NOTE_ROUTING_CAPACITY as u64 {
            routing.insert(id, 1);
        }

        routing.insert(9_999, 3);

        assert_eq!(routing.len(), NOTE_ROUTING_CAPACITY);
        assert_eq!(routing.take(9_999), None);
        assert_eq!(routing.take(0), Some(1));
    }
}
