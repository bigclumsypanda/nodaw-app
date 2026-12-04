use nodaw_dsp::engine::{chase_events, plan_track_index, PreviewNote};

use super::control::{AudioDeviceInfo, EngineUpdate, PlaybackService, PlaybackStatus};

impl PlaybackService {
    pub fn play(&self) -> Result<(), String> {
        {
            let _serial = self.inner.command.lock().expect("command lock");
            let mut control = self.inner.control.lock().expect("playback lock");

            if control.plan.is_none() {
                return Err("no plan loaded".into());
            }

            control.playing = true;
            control.enqueue(EngineUpdate::SetPlaying(true));
        }

        self.flush_pending()
    }

    pub fn pause(&self) -> Result<(), String> {
        {
            let _serial = self.inner.command.lock().expect("command lock");
            let mut control = self.inner.control.lock().expect("playback lock");
            control.playing = false;
            control.enqueue(EngineUpdate::SetPlaying(false));
        }

        self.flush_pending()
    }

    pub fn preview_note(
        &self,
        track: &str,
        pitch: u8,
        velocity: u8,
        id: u32,
        on: bool,
    ) -> Result<(), String> {
        {
            let _serial = self.inner.command.lock().expect("command lock");
            let mut control = self.inner.control.lock().expect("playback lock");
            let Some(plan) = control.plan.as_ref() else {
                return Err("no plan loaded".into());
            };
            let Some(&index) = plan_track_index(plan).get(track) else {
                return Err(format!("unknown track `{track}`"));
            };

            control.enqueue(EngineUpdate::Preview(PreviewNote {
                track: index,
                id: u64::MAX - u64::from(id),
                pitch: pitch.min(127),
                velocity: velocity.min(127),
                on,
            }));
        }

        self.flush_pending()
    }

    pub fn stop(&self) -> Result<(), String> {
        {
            let _serial = self.inner.command.lock().expect("command lock");
            let mut control = self.inner.control.lock().expect("playback lock");
            control.playing = false;
            control.position = 0;
            control.enqueue(EngineUpdate::SetPlaying(false));
            control.enqueue(EngineUpdate::Seek {
                frame: 0,
                chase: Vec::new(),
            });
        }

        self.flush_pending()
    }

    pub fn seek(&self, frame: u64) -> Result<(), String> {
        let _serial = self.inner.command.lock().expect("command lock");
        let chase = {
            let control = self.inner.control.lock().expect("playback lock");
            let Some(plan) = control.plan.as_ref() else {
                return Err("no plan loaded".into());
            };

            chase_events(plan, frame)
        };

        {
            let mut control = self.inner.control.lock().expect("playback lock");
            control.position = frame;
            control.enqueue(EngineUpdate::Seek { frame, chase });
        }

        self.flush_pending()
    }

    pub fn set_loop(&self, range: Option<(u64, u64)>) -> Result<(), String> {
        if let Some((start, end)) = range {
            if end <= start {
                return Err("loop end must be after loop start".into());
            }
        }

        let _serial = self.inner.command.lock().expect("command lock");
        let chase = {
            let control = self.inner.control.lock().expect("playback lock");
            let Some(plan) = control.plan.as_ref() else {
                return Err("no plan loaded".into());
            };

            range
                .map(|(start, _)| chase_events(plan, start))
                .unwrap_or_default()
        };

        {
            let mut control = self.inner.control.lock().expect("playback lock");
            control.loop_range = range;
            control.loop_chase = chase.clone();
            control.enqueue(EngineUpdate::SetLoop { range, chase });
        }

        self.flush_pending()
    }

    pub fn set_buffer_frames(&self, frames: u32) -> Result<(), String> {
        let frames = frames.clamp(32, 8_192);
        let _serial = self.inner.command.lock().expect("command lock");

        {
            let mut control = self.inner.control.lock().expect("playback lock");

            if control.buffer_frames == frames {
                return Ok(());
            }

            control.buffer_frames = frames;
            control.rebuild_requested = true;
            control.detail = "buffer size change: rebuilding device".into();
        }

        Ok(())
    }

    pub fn set_light_quality(&self, light: bool) {
        let _serial = self.inner.command.lock().expect("command lock");
        let previous = self
            .inner
            .light
            .swap(light, std::sync::atomic::Ordering::Relaxed);

        if previous != light {
            self.inner.instruments.forget();
        }
    }

    pub fn set_spectrum_tap(&self, tap: Option<(u16, u16)>) {
        self.inner.telemetry.spectrum.set_target(tap);
    }

    pub fn set_device(&self, device_id: Option<String>) -> Result<(), String> {
        let _serial = self.inner.command.lock().expect("command lock");

        {
            let mut control = self.inner.control.lock().expect("playback lock");

            if control.device_id == device_id {
                return Ok(());
            }

            control.device_id = device_id;
            control.rebuild_requested = true;
            control.detail = "audio device change: rebuilding".into();
        }

        Ok(())
    }

    pub fn list_devices() -> Vec<AudioDeviceInfo> {
        use cpal::traits::{DeviceTrait, HostTrait};

        let host = cpal::default_host();
        let default_id = host
            .default_output_device()
            .and_then(|device| device.id().ok())
            .map(|id| id.to_string());
        let mut devices = Vec::new();

        if let Ok(outputs) = host.output_devices() {
            for device in outputs {
                let id = device.id().map(|id| id.to_string()).unwrap_or_default();
                let name = device
                    .description()
                    .map(|description| description.name().to_string())
                    .unwrap_or_else(|_| id.clone());
                let is_default = Some(id.clone()) == default_id;

                devices.push(AudioDeviceInfo {
                    id,
                    name,
                    is_default,
                });
            }
        }

        devices
    }

    pub fn status(&self) -> PlaybackStatus {
        let control = self.inner.control.lock().expect("playback lock");
        let telemetry = self.inner.telemetry.snapshot();
        let (loop_start, loop_end) = match control.loop_range {
            Some((start, end)) => (Some(start), Some(end)),
            None => (None, None),
        };

        PlaybackStatus {
            state: control.state.clone(),
            detail: control.detail.clone(),
            channel: control.channel.clone(),
            sample_rate: control.sample_rate,
            buffer_frames: control.device_buffer_frames,
            playing: telemetry.playing,
            position_frames: telemetry.frame,
            loop_start,
            loop_end,
            xruns: telemetry.xruns,
            pending_updates: control.pending.len(),
            dropped_updates: control.pending_dropped,
            leaked_reclaims: telemetry.leaked_reclaims,
            has_plan: control.plan.is_some(),
            device_id: control.device_id.clone(),
            generation: control.generation,
            structural_swaps: control.structural_swaps,
            in_place_inserts: control.in_place_inserts,
        }
    }
}
