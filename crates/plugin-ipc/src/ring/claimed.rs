use std::sync::atomic::Ordering;
use std::time::Duration;

use super::{Mapping, RingEvent, Transport, DONE};
use crate::wake;

pub struct BlockView<'a> {
    pub seq: u32,
    pub reset_seq: u32,
    pub position: u64,
    pub frames: usize,
    pub transport: Transport,
    pub events: &'a [RingEvent],
    pub input: [&'a [f32]; 2],
    pub output: [&'a mut [f32]; 2],
}

/// ```compile_fail
/// # fn late(consumer: &mut nodaw_plugin_ipc::ring::RingConsumer) {
/// let mut block = consumer.claim().unwrap();
/// let mut view = block.view();
/// let output = view.output[0].as_mut();
/// block.finish(std::time::Duration::ZERO);
/// output[0] = 1.0; // the slot is the parent's again
/// # }
/// ```
/// ```compile_fail
/// # fn late(consumer: &mut nodaw_plugin_ipc::ring::RingConsumer) {
/// let mut block = consumer.claim().unwrap();
/// let events = block.view().events;
/// block.finish(std::time::Duration::ZERO);
/// let _ = events.len();
/// # }
/// ```
/// ```compile_fail
/// # fn late(consumer: &mut nodaw_plugin_ipc::ring::RingConsumer) {
/// let mut block = consumer.claim().unwrap();
/// let input = block.view().input[0];
/// drop(block);
/// let _ = input.len();
/// # }
/// ```
/// ```compile_fail
/// # fn late(consumer: &mut nodaw_plugin_ipc::ring::RingConsumer) {
/// let mut block = consumer.claim().unwrap();
/// let [left, _right] = block.view().output;
/// block.finish(std::time::Duration::ZERO);
/// left[0] = 1.0;
/// # }
/// ```
pub struct Claimed<'a> {
    mapping: &'a Mapping,
    index: usize,
    busy: Duration,
    view: BlockView<'a>,
}

impl<'a> Claimed<'a> {
    pub(super) fn new(mapping: &'a Mapping, index: usize, view: BlockView<'a>) -> Self {
        Self {
            mapping,
            index,
            busy: Duration::ZERO,
            view,
        }
    }

    pub fn view(&mut self) -> BlockView<'_> {
        let [left, right] = &mut self.view.output;

        BlockView {
            seq: self.view.seq,
            reset_seq: self.view.reset_seq,
            position: self.view.position,
            frames: self.view.frames,
            transport: self.view.transport,
            events: self.view.events,
            input: self.view.input,
            output: [left, right],
        }
    }

    pub fn finish(mut self, busy: Duration) {
        self.busy = busy;
    }
}

impl Drop for Claimed<'_> {
    fn drop(&mut self) {
        let slot = self.mapping.slot(self.index);
        let header = self.mapping.header();

        slot.done_ns.store(wake::monotonic_ns(), Ordering::Relaxed);
        header
            .busy_ns
            .fetch_add(self.busy.as_nanos() as u64, Ordering::Relaxed);
        header.processed.fetch_add(1, Ordering::Relaxed);
        slot.state.store(DONE, Ordering::Release);
        header.done_bell.fetch_add(1, Ordering::Release);
        self.mapping.bells.wake(wake::Bell::Done, &header.done_bell);
    }
}
