// Checked on Windows only.

use cpal::traits::{DeviceTrait, HostTrait};

pub(crate) fn open(host: &cpal::Host) -> Option<(cpal::Device, Option<String>)> {
    let Some(id) = current_id(host) else {
        return host.default_output_device().map(|device| (device, None));
    };
    let listed = host.output_devices().ok().and_then(|mut devices| {
        devices.find(|device| {
            device
                .id()
                .map(|found| found.to_string() == id)
                .unwrap_or(false)
        })
    });

    match listed {
        Some(device) => Some((device, Some(id))),
        None => host.default_output_device().map(|device| (device, None)),
    }
}

pub(crate) fn current_id(host: &cpal::Host) -> Option<String> {
    host.default_output_device()
        .and_then(|device| device.id().ok())
        .map(|id| id.to_string())
}
