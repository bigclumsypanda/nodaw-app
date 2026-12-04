use super::EngineInner;

impl EngineInner {
    pub fn seek(&mut self, frame: u64) {
        self.move_cursors(frame);

        for track in &mut self.tracks {
            track.reset(frame);
        }

        for bus in &mut self.buses {
            bus.reset(frame);
        }

        self.master.reset(frame);
        self.scratch.track_post.fill(0.0);
        self.scratch.bus_post.fill(0.0);
        self.scratch.bus_post_prev.fill(0.0);
    }

    pub fn enter(&mut self, frame: u64) {
        self.move_cursors(frame);

        for track in &mut self.tracks {
            track.enter(frame);
        }

        for bus in &mut self.buses {
            bus.enter(frame);
        }

        self.master.enter(frame);
    }

    pub fn take_state_from(&mut self, old: &mut EngineInner) {
        for track in &mut self.tracks {
            let Some(&index) = old.track_index.get(&track.id) else {
                continue;
            };
            let Some(before) = old.tracks.get_mut(index as usize) else {
                continue;
            };

            for (insert, previous) in track.inserts.iter_mut().zip(before.inserts.iter_mut()) {
                insert.take_state_from(previous);
            }
        }

        for bus in &mut self.buses {
            let Some(before) = old
                .buses
                .iter_mut()
                .find(|candidate| candidate.id == bus.id)
            else {
                continue;
            };

            for (insert, previous) in bus.inserts.iter_mut().zip(before.inserts.iter_mut()) {
                insert.take_state_from(previous);
            }
        }

        for (insert, previous) in self
            .master
            .inserts
            .iter_mut()
            .zip(old.master.inserts.iter_mut())
        {
            insert.take_state_from(previous);
        }
    }

    pub fn wrap(&mut self, frame: u64) {
        self.move_cursors(frame);

        for track in &mut self.tracks {
            track.wrap(frame);
        }

        for bus in &mut self.buses {
            bus.wrap(frame);
        }

        self.master.wrap(frame);
    }

    fn move_cursors(&mut self, frame: u64) {
        self.frame = frame;
        self.cursor = self.events.partition_point(|event| event.frame < frame);

        for patch in &mut self.event_patches {
            patch.cursor = patch.events.partition_point(|event| event.frame < frame);
        }

        super::automation::restore_lane_targets(
            &mut self.tracks,
            &mut self.buses,
            &mut self.master,
            &self.automation,
        );

        for lane in &mut self.automation {
            lane.cursor = lane
                .points
                .partition_point(|point| point.frame <= frame)
                .saturating_sub(1);
        }
    }

    pub(crate) fn take_faded_effect(&mut self) -> Option<Box<dyn crate::traits::Effect>> {
        if self.faded_pending == 0 {
            return None;
        }

        let inserts = self
            .tracks
            .iter_mut()
            .flat_map(|track| track.inserts.iter_mut())
            .chain(self.buses.iter_mut().flat_map(|bus| bus.inserts.iter_mut()))
            .chain(self.master.inserts.iter_mut());

        for insert in inserts {
            if let Some(effect) = insert.take_faded() {
                self.faded_pending -= 1;

                return Some(effect);
            }
        }

        None
    }
}
