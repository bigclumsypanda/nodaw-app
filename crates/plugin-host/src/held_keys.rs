pub struct HeldKeys {
    counts: [[u16; 128]; 16],
    held: usize,
}

impl HeldKeys {
    pub fn new() -> Self {
        Self {
            counts: [[0; 128]; 16],
            held: 0,
        }
    }

    pub fn press(&mut self, channel: i16, key: i16) {
        if let Some(count) = self.slot(channel, key) {
            *count = count.saturating_add(1);
            self.held += 1;
        }
    }

    pub fn release(&mut self, channel: i16, key: i16) {
        if let Some(count) = self.slot(channel, key) {
            if *count > 0 {
                *count -= 1;
                self.held -= 1;
            }
        }
    }

    pub fn release_channel(&mut self, channel: i16) {
        let Some(keys) = usize::try_from(channel)
            .ok()
            .and_then(|channel| self.counts.get_mut(channel))
        else {
            return;
        };

        self.held -= keys.iter().map(|count| usize::from(*count)).sum::<usize>();
        keys.fill(0);
    }

    pub fn is_empty(&self) -> bool {
        self.held == 0
    }

    pub fn drain(&mut self, mut each: impl FnMut(i16, i16)) {
        for (channel, keys) in self.counts.iter_mut().enumerate() {
            for (key, count) in keys.iter_mut().enumerate() {
                if *count > 0 {
                    *count = 0;
                    each(channel as i16, key as i16);
                }
            }
        }

        self.held = 0;
    }

    fn slot(&mut self, channel: i16, key: i16) -> Option<&mut u16> {
        let (channel, key) = (usize::try_from(channel).ok()?, usize::try_from(key).ok()?);

        self.counts.get_mut(channel)?.get_mut(key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_stays_held_until_each_of_its_notes_ends() {
        let mut held = HeldKeys::new();

        held.press(0, 60);
        held.press(0, 60);
        held.press(2, 64);
        held.press(0, 200);
        held.release(0, 60);
        held.release(0, 61);

        let mut keys = Vec::new();

        held.drain(|channel, key| keys.push((channel, key)));

        assert_eq!(keys, vec![(0, 60), (2, 64)]);
        assert!(held.is_empty());

        held.press(3, 10);
        held.press(3, 11);
        held.release_channel(3);

        assert!(held.is_empty());
    }
}
