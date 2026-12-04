use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use nodaw_dsp::engine::{
    bounded, chase_events, ChaseEvent, Engine, EngineError, OutputMode, Reclaimed,
};
use nodaw_dsp::plan::RenderPlan;

use super::control::{Control, EngineUpdate, PlaybackService};
use super::default_output;
use super::device::{self, DeviceStreams};

const RECLAIM_RING: usize = 32;
const DEFAULT_CHECK: Duration = Duration::from_secs(1);
const RECONNECT_GRACE: Duration = Duration::from_secs(15);

pub(crate) struct BuildRequest {
    pub(crate) plan: Arc<RenderPlan>,
    pub(crate) playing: bool,
    pub(crate) position: u64,
    pub(crate) chase: Vec<ChaseEvent>,
    pub(crate) loop_range: Option<(u64, u64)>,
    pub(crate) loop_chase: Vec<ChaseEvent>,
    pub(crate) buffer_frames: u32,
    pub(crate) device_id: Option<String>,
}

pub(crate) fn build_request(control: &mut Control) -> Option<BuildRequest> {
    PlaybackService::drain_reclaimed(control);
    let plan = control.plan.clone()?;
    let position = control.position;
    let chase = chase_events(&plan, position);

    Some(BuildRequest {
        plan,
        playing: control.playing,
        position,
        chase,
        loop_range: control.loop_range,
        loop_chase: std::mem::take(&mut control.loop_chase),
        buffer_frames: control.buffer_frames,
        device_id: control.device_id.clone(),
    })
}

fn should_rebuild(stream_present: bool, failed: bool, requested: bool) -> bool {
    !stream_present || failed || requested
}

fn build_engine(service: &PlaybackService, request: &BuildRequest) -> Result<Engine, EngineError> {
    let mut engine = crate::background::prepare_live(|| {
        Engine::with_factories(
            &request.plan,
            OutputMode::Export,
            service.engine_factories(),
        )
    })?;

    engine.seek(request.position);
    engine.chase(&request.chase);
    engine.set_cost_clock(monotonic_nanos);

    Ok(engine)
}

fn monotonic_nanos() -> u64 {
    static ORIGIN: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

    ORIGIN
        .get_or_init(std::time::Instant::now)
        .elapsed()
        .as_nanos() as u64
}

fn default_moved(streams: Option<&DeviceStreams>, checked: &mut Instant) -> bool {
    let Some(followed) = streams.and_then(|stream| stream.followed_default.as_ref()) else {
        return false;
    };

    if checked.elapsed() < DEFAULT_CHECK {
        return false;
    }

    *checked = Instant::now();

    default_output::current_id(&cpal::default_host()).as_ref() != Some(followed)
}

fn device_failure(failing_since: Instant, message: String) -> (&'static str, String) {
    if failing_since.elapsed() < RECONNECT_GRACE {
        return ("reconnecting", "reconnecting to the audio device".into());
    }

    ("error", message)
}

pub(crate) fn supervise(service: &Arc<PlaybackService>) {
    let inner = &service.inner;
    let mut streams: Option<DeviceStreams> = None;
    let mut backoff = Duration::from_millis(250);
    let mut failing_since: Option<Instant> = None;
    let mut default_checked = Instant::now();

    loop {
        let failed = streams
            .as_ref()
            .map(|stream| stream.failed.load(Ordering::Relaxed))
            .unwrap_or(false);
        let moved = default_moved(streams.as_ref(), &mut default_checked);

        let rebuild = {
            let mut control = inner.control.lock().expect("playback lock");
            let requested = control.rebuild_requested || moved;
            control.rebuild_requested = false;

            should_rebuild(streams.is_some(), failed, requested)
        };

        if rebuild {
            streams = None;

            let request = {
                let mut control = inner.control.lock().expect("playback lock");
                control.producer = None;
                build_request(&mut control)
            };

            if let Some(request) = request {
                let telemetry = Arc::clone(&inner.telemetry);

                match build_engine(service, &request) {
                    Ok(engine) => {
                        let (producer, consumer) = bounded::<EngineUpdate>(64);
                        let (reclaimed_tx, reclaimed_rx) = bounded::<Reclaimed>(RECLAIM_RING);

                        match device::build(
                            engine,
                            consumer,
                            reclaimed_tx,
                            Arc::clone(&telemetry),
                            request.buffer_frames,
                            request.playing,
                            request.loop_range,
                            request.loop_chase,
                            request.device_id.as_deref(),
                            Arc::clone(&inner.reclaim_signal),
                        ) {
                            Ok(running) => {
                                telemetry.set_device_ok(true);
                                let mut control = inner.control.lock().expect("playback lock");
                                control.producer = Some(producer);
                                control.reclaimed = Some(reclaimed_rx);
                                control.channel = running.channel.clone();
                                control.sample_rate = running.sample_rate;
                                control.device_buffer_frames = running.buffer_frames;
                                control.state = "ready".into();
                                control.detail =
                                    format!("{} @ {} Hz", running.channel, running.sample_rate);
                                streams = Some(running);
                                backoff = Duration::from_millis(250);
                                failing_since = None;
                            }
                            Err(message) => {
                                telemetry.set_device_ok(false);
                                let since = *failing_since.get_or_insert_with(Instant::now);
                                let (state, detail) = device_failure(since, message);
                                let mut control = inner.control.lock().expect("playback lock");
                                control.state = state.into();
                                control.detail = detail;
                                control.device_buffer_frames = 0;
                            }
                        }
                    }
                    Err(error) => {
                        let mut control = inner.control.lock().expect("playback lock");
                        control.state = "error".into();
                        control.detail = format!("cannot build engine: {error}");
                    }
                }
            }

            thread::sleep(backoff);
            backoff = (backoff * 2).min(Duration::from_secs(2));
            continue;
        }

        compact_if_needed(service);

        {
            let mut control = inner.control.lock().expect("playback lock");

            if inner.telemetry.take_reached_end() {
                control.playing = false;
                control.position = 0;
            }

            if control.playing {
                control.position = inner.telemetry.frame();
            }
        }

        let _ = service.flush_pending();

        thread::sleep(Duration::from_millis(50));
    }
}

fn compact_if_needed(service: &Arc<PlaybackService>) {
    let inner = &service.inner;

    if !inner.telemetry.take_needs_compaction() {
        return;
    }

    let snapshot = {
        let control = inner.control.lock().expect("playback lock");

        control
            .plan
            .as_ref()
            .map(|plan| (Arc::clone(plan), control.position))
    };
    let Some((plan, position)) = snapshot else {
        return;
    };

    match Engine::prepare_with(&plan, service.engine_factories()) {
        Ok(prepared) => {
            let chase = chase_events(&plan, position);
            let mut control = inner.control.lock().expect("playback lock");

            control.enqueue(EngineUpdate::Swap(prepared, position, chase));
            control.event_updates_since_full = 0;
        }
        Err(error) => {
            let mut control = inner.control.lock().expect("playback lock");
            control.detail = format!("cannot compact plan: {error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{build_request, BuildRequest};
    use crate::playback::control::{Control, PlaybackService};
    use nodaw_dsp::plan::PlanDiff;
    use nodaw_dsp::testing::fixture_plan;

    fn request_after(diffs: Vec<PlanDiff>, position: u64) -> BuildRequest {
        let service = PlaybackService::new();

        service.load_plan(fixture_plan()).expect("load plan");

        if !diffs.is_empty() {
            service.apply_diffs(diffs).expect("apply diffs");
        }

        service.seek(position).expect("seek");

        let mut control = service.inner.control.lock().expect("playback lock");

        build_request(&mut control).expect("build request")
    }

    #[test]
    fn rebuild_uses_the_edited_plan_and_restores_the_position() {
        let request = request_after(
            vec![PlanDiff::SetTrackParams {
                id: "pad".into(),
                gain_db: None,
                pan: None,
                mute: Some(true),
                solo: None,
            }],
            12_000,
        );

        let pad = request
            .plan
            .tracks
            .iter()
            .find(|track| track.id == "pad")
            .expect("pad track");

        assert!(pad.mute, "the rebuild plan lost the mute diff");
        assert_eq!(request.position, 12_000);
        assert!(!request.chase.is_empty(), "held notes were not chased");
    }

    #[test]
    fn sampled_instruments_play_on_initial_build_and_device_recovery() {
        use nodaw_dsp::export::wav::{encode_wav, WavSampleFormat};
        use nodaw_dsp::sampler::sfizz::sfizz_plan;

        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "nodaw-playback-sfizz-{}-{nonce}",
            std::process::id()
        ));
        let pack = root.join("pack");

        std::fs::create_dir_all(&pack).expect("pack");

        let samples: Vec<f32> = (0..9_600)
            .flat_map(|frame| {
                let sample = (frame as f32 * 440.0 / 48_000.0 * std::f32::consts::TAU).sin() * 0.1;

                [sample, sample]
            })
            .collect();
        let wav = encode_wav(&samples, 48_000, None, None, WavSampleFormat::F32);

        std::fs::write(pack.join("tone.wav"), &wav).expect("wav");
        let sfz = "<region> sample=tone.wav pitch_keycenter=60\n";

        std::fs::write(pack.join("tone.sfz"), sfz).expect("sfz");
        std::fs::write(
            pack.join("pack.json"),
            serde_json::json!({
                "files": [
                    {"path": "tone.wav", "bytes": wav.len()},
                    {"path": "tone.sfz", "bytes": sfz.len()}
                ]
            })
            .to_string(),
        )
        .expect("manifest");

        let service = PlaybackService::new();

        service.set_content_root(root.clone());

        let mut plan = fixture_plan();

        plan.tracks.truncate(1);
        plan.tracks[0].instrument = sfizz_plan("pack/tone.sfz", 0.0);
        plan.tracks[0].bus = "master".into();
        plan.tracks[0].sends.clear();
        plan.tracks[0].inserts.clear();
        plan.buses.clear();
        plan.master.inserts.clear();
        plan.events.retain(|event| event.kind.track() == "pad");
        plan.automation.clear();

        service.load_plan(plan).expect("load sampled plan");

        for position in [0, 2_400] {
            service.seek(position).expect("seek");

            let request = build_request(&mut service.inner.control.lock().expect("playback lock"))
                .expect("request");
            let mut engine = super::build_engine(&service, &request).expect("build sampled engine");

            assert_eq!(engine.frame(), position);

            let mut output = [0.0f32; 512];

            engine.process(&mut output);

            assert!(
                output.iter().any(|sample| sample.abs() > 0.0001),
                "sampled instrument is silent after rebuild at {position}"
            );
        }

        std::fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn replace_plan_refreshes_the_track_snapshot() {
        let mut next = fixture_plan();

        next.tracks.truncate(2);
        for track in &mut next.tracks {
            for insert in &mut track.inserts {
                if let Some(params) = insert.params.as_object_mut() {
                    params.remove("sidechain");
                }
            }
        }

        next.events
            .retain(|event| matches!(event.kind.track(), "pad" | "bass"));
        next.automation
            .retain(|lane| lane.track == "pad" || lane.track == "bass");
        next.hash = "replaced".into();

        let request = request_after(
            vec![PlanDiff::ReplacePlan {
                plan: Box::new(next),
            }],
            0,
        );

        assert_eq!(request.plan.tracks.len(), 2);
        assert_eq!(request.plan.hash, "replaced");
    }

    #[test]
    fn a_device_that_will_not_open_reconnects_quietly_before_its_error_shows() {
        let fresh = super::device_failure(std::time::Instant::now(), "no output config".into());
        let lasting = super::device_failure(
            std::time::Instant::now() - super::RECONNECT_GRACE,
            "no output config".into(),
        );

        assert_eq!(fresh.0, "reconnecting");
        assert_eq!(lasting, ("error", "no output config".to_string()));
    }

    #[test]
    fn a_failed_or_requested_stream_rebuilds() {
        assert!(
            super::should_rebuild(false, false, false),
            "no stream must build"
        );
        assert!(
            super::should_rebuild(true, true, false),
            "a failed stream must rebuild"
        );
        assert!(
            super::should_rebuild(true, false, true),
            "a requested rebuild must run"
        );
        assert!(
            !super::should_rebuild(true, false, false),
            "a healthy stream stays"
        );
    }

    #[test]
    fn control_starts_without_a_plan() {
        let mut control = Control::new();

        assert!(build_request(&mut control).is_none());
    }
}
