use cpal::traits::HostTrait;

pub(crate) fn open(host: &cpal::Host) -> Option<(cpal::Device, Option<String>)> {
    host.default_output_device().map(|device| (device, None))
}

pub(crate) fn current_id(_host: &cpal::Host) -> Option<String> {
    None
}
