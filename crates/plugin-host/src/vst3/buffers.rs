use nodaw_plugin_ipc::ring::{BlockView, MAX_BLOCK};
use vst3::Steinberg::Vst::{AudioBusBuffers, AudioBusBuffers__type0};

use super::audio::Layout;

pub(super) struct Buffers {
    pub(super) inputs: Vec<Vec<Vec<f32>>>,
    pub(super) outputs: Vec<Vec<Vec<f32>>>,
    _input_pointers: Vec<Vec<*mut f32>>,
    _output_pointers: Vec<Vec<*mut f32>>,
    pub(super) input_buses: Vec<AudioBusBuffers>,
    pub(super) output_buses: Vec<AudioBusBuffers>,
}

impl Buffers {
    pub(super) fn new(layout: &Layout) -> Self {
        let channels = |counts: &[u32]| -> Vec<Vec<Vec<f32>>> {
            counts
                .iter()
                .map(|count| (0..*count).map(|_| vec![0.0; MAX_BLOCK]).collect())
                .collect()
        };
        let mut inputs = channels(&layout.inputs);
        let mut outputs = channels(&layout.outputs);
        let pointers = |buses: &mut Vec<Vec<Vec<f32>>>| -> Vec<Vec<*mut f32>> {
            buses
                .iter_mut()
                .map(|bus| bus.iter_mut().map(|channel| channel.as_mut_ptr()).collect())
                .collect()
        };
        let mut input_pointers = pointers(&mut inputs);
        let mut output_pointers = pointers(&mut outputs);
        let buses = |pointers: &mut Vec<Vec<*mut f32>>| -> Vec<AudioBusBuffers> {
            pointers
                .iter_mut()
                .map(|bus| AudioBusBuffers {
                    numChannels: bus.len() as i32,
                    silenceFlags: 0,
                    __field0: AudioBusBuffers__type0 {
                        channelBuffers32: bus.as_mut_ptr(),
                    },
                })
                .collect()
        };
        let input_buses = buses(&mut input_pointers);
        let output_buses = buses(&mut output_pointers);

        Self {
            inputs,
            outputs,
            _input_pointers: input_pointers,
            _output_pointers: output_pointers,
            input_buses,
            output_buses,
        }
    }

    pub(super) fn silence(&mut self, frames: usize) {
        for channel in self.inputs.iter_mut().flatten() {
            channel[..frames].fill(0.0);
        }
    }

    pub(super) fn clear_output_flags(&mut self) {
        for bus in &mut self.output_buses {
            bus.silenceFlags = 0;
        }
    }

    // Some plugins flag a channel silent without writing it.
    pub(super) fn honour_output_flags(&mut self, bus: usize, frames: usize) {
        let flags = self.output_buses[bus].silenceFlags;

        for (channel, buffer) in self.outputs[bus].iter_mut().enumerate().take(64) {
            if flags & (1 << channel) != 0 {
                buffer[..frames].fill(0.0);
            }
        }
    }

    pub(super) fn output_peak(&mut self, bus: usize, frames: usize) -> f32 {
        self.honour_output_flags(bus, frames);
        self.outputs[bus]
            .iter()
            .flat_map(|channel| channel[..frames].iter())
            .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
    }

    pub(super) fn fill_inputs(&mut self, layout: &Layout, block: &BlockView) {
        let frames = block.frames;

        for (index, bus) in self.inputs.iter_mut().enumerate() {
            let main = layout.main_input == Some(index);

            for (channel, buffer) in bus.iter_mut().enumerate() {
                match block.input.get(channel.min(1)) {
                    Some(input) if main => buffer[..frames].copy_from_slice(input),
                    _ => buffer[..frames].fill(0.0),
                }
            }
        }

        for bus in &mut self.input_buses {
            bus.silenceFlags = 0;
        }
    }
}
