use crate::engine::graph::{EngineLane, INTERNAL_BLOCK_FRAMES};
use crate::engine::mix::TrackBlock;
use crate::traits::SplitEvent;

pub(crate) struct Scratch {
    pub(crate) stereo_a: Vec<f32>,
    pub(crate) stereo_b: Vec<f32>,
    pub(crate) bus_left: Vec<f32>,
    pub(crate) bus_right: Vec<f32>,
    pub(crate) master_left: Vec<f32>,
    pub(crate) master_right: Vec<f32>,
    pub(crate) track_post: Vec<f32>,
    pub(crate) bus_post: Vec<f32>,
    pub(crate) bus_post_prev: Vec<f32>,
    pub(crate) event_lists: Vec<Vec<SplitEvent>>,
    pub(crate) auto_gain: Vec<f32>,
    pub(crate) auto_pan: Vec<f32>,
}

impl Scratch {
    pub(crate) fn new(track_count: usize, bus_count: usize) -> Self {
        let block = INTERNAL_BLOCK_FRAMES;

        Self {
            stereo_a: vec![0.0; block * 2],
            stereo_b: vec![0.0; block * 2],
            bus_left: vec![0.0; bus_count * block],
            bus_right: vec![0.0; bus_count * block],
            master_left: vec![0.0; block],
            master_right: vec![0.0; block],
            track_post: vec![0.0; track_count * block * 2],
            bus_post: vec![0.0; bus_count * block * 2],
            bus_post_prev: vec![0.0; bus_count * block * 2],
            event_lists: (0..track_count).map(|_| Vec::with_capacity(64)).collect(),
            auto_gain: vec![f32::NAN; track_count * block],
            auto_pan: vec![f32::NAN; track_count * block],
        }
    }

    pub(crate) fn track_block<'a>(
        &'a self,
        track: usize,
        frames: usize,
        sample_rate: f32,
        start_frame: u64,
        sidechains: bool,
        lanes: &'a [EngineLane],
    ) -> TrackBlock<'a> {
        let range = track * INTERNAL_BLOCK_FRAMES..track * INTERNAL_BLOCK_FRAMES + frames;

        TrackBlock {
            events: &self.event_lists[track],
            auto_gain: &self.auto_gain[range.clone()],
            auto_pan: &self.auto_pan[range],
            track_post: if sidechains { &self.track_post } else { &[] },
            bus_post_prev: &self.bus_post_prev,
            frames,
            block: INTERNAL_BLOCK_FRAMES,
            sample_rate,
            start_frame,
            track: track as u16,
            lanes,
        }
    }
}
