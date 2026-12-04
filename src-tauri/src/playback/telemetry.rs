use std::sync::atomic::{
    AtomicBool, AtomicI32, AtomicU32, AtomicU64, AtomicU8, AtomicUsize, Ordering,
};

use super::load::{LoadMeter, LoadStats};
use super::spectrum::{SpectrumAnalyzer, SpectrumRing, SpectrumSnapshot};
use crate::realtime::Promotion;

pub const MAX_METERS: usize = 258;

pub struct Telemetry {
    frame: AtomicU64,
    playing: AtomicBool,
    xruns: AtomicU64,
    device_ok: AtomicBool,
    callback_micros: AtomicU64,
    leaked_reclaims: AtomicU64,
    needs_compaction: AtomicBool,
    reached_end: AtomicBool,
    meter_frames: AtomicU64,
    meter_count: AtomicUsize,
    meters: [AtomicU32; MAX_METERS],
    meter_energy: [AtomicU32; MAX_METERS],
    load: LoadMeter,
    track_load: [AtomicU32; MAX_METERS],
    gain_reduction: [AtomicU32; MAX_METERS],
    pub spectrum: SpectrumRing,
    analyzer: std::sync::Mutex<SpectrumAnalyzer>,
    audio_thread: AtomicI32,
    realtime: AtomicU8,
}

const REALTIME_PENDING: u8 = 0;
const REALTIME_DIRECT: u8 = 1;
const REALTIME_RTKIT: u8 = 2;
const REALTIME_OFF: u8 = 3;

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetrySnapshot {
    pub frame: u64,
    pub playing: bool,
    pub xruns: u64,
    pub device_ok: bool,
    pub callback_micros: u64,
    pub meters: Vec<f32>,
    pub meter_rms: Vec<f32>,
    pub leaked_reclaims: u64,
    pub plugins: Vec<crate::plugin_host::PluginTelemetry>,
    pub load: LoadStats,
    pub track_load: Vec<f32>,
    pub gain_reduction: Vec<f32>,
    pub realtime: &'static str,
    pub spectrum: Option<SpectrumSnapshot>,
}

impl TelemetrySnapshot {
    pub fn same_view(&self, other: &Self) -> bool {
        self.frame == other.frame
            && self.playing == other.playing
            && self.xruns == other.xruns
            && self.device_ok == other.device_ok
            && self.leaked_reclaims == other.leaked_reclaims
            && self.meters == other.meters
            && self.meter_rms == other.meter_rms
            && self.plugins == other.plugins
            && self.realtime == other.realtime
    }
}

impl Default for Telemetry {
    fn default() -> Self {
        Self::new()
    }
}

impl Telemetry {
    pub fn new() -> Self {
        Self {
            frame: AtomicU64::new(0),
            playing: AtomicBool::new(false),
            xruns: AtomicU64::new(0),
            device_ok: AtomicBool::new(false),
            callback_micros: AtomicU64::new(0),
            leaked_reclaims: AtomicU64::new(0),
            needs_compaction: AtomicBool::new(false),
            reached_end: AtomicBool::new(false),
            meter_frames: AtomicU64::new(0),
            meter_count: AtomicUsize::new(0),
            meters: [const { AtomicU32::new(0) }; MAX_METERS],
            meter_energy: [const { AtomicU32::new(0) }; MAX_METERS],
            load: LoadMeter::new(),
            track_load: [const { AtomicU32::new(0) }; MAX_METERS],
            gain_reduction: [const { AtomicU32::new(0) }; MAX_METERS],
            spectrum: SpectrumRing::new(),
            analyzer: std::sync::Mutex::new(SpectrumAnalyzer::new()),
            audio_thread: AtomicI32::new(0),
            realtime: AtomicU8::new(REALTIME_PENDING),
        }
    }

    pub fn record_load(&self, micros: u64, budget_micros: u64) {
        self.load.record(micros, budget_micros);
    }

    pub fn store_track_load(&self, costs: &[u32]) {
        for (index, cost) in costs.iter().take(MAX_METERS).enumerate() {
            self.track_load[index].store(*cost, Ordering::Relaxed);
        }
    }

    pub fn store_gain_reduction(&self, reduction: &[f32]) {
        for (index, value) in reduction.iter().take(MAX_METERS).enumerate() {
            // Non-negative floats order like their bits.
            self.gain_reduction[index].fetch_max(value.max(0.0).to_bits(), Ordering::Relaxed);
        }
    }

    pub fn reset_gain_reduction(&self) {
        for reduction in &self.gain_reduction {
            reduction.store(0, Ordering::Relaxed);
        }
    }

    pub fn report_audio_thread(&self, tid: i32) {
        self.audio_thread.store(tid, Ordering::Relaxed);
    }

    pub fn audio_thread(&self) -> i32 {
        self.audio_thread.load(Ordering::Relaxed)
    }

    pub fn reset_audio_thread(&self) {
        self.audio_thread.store(0, Ordering::Relaxed);
        self.realtime.store(REALTIME_PENDING, Ordering::Relaxed);
    }

    pub fn set_realtime(&self, promotion: Option<Promotion>) {
        let value = match promotion {
            Some(Promotion::Direct) => REALTIME_DIRECT,
            Some(Promotion::Rtkit) => REALTIME_RTKIT,
            None => REALTIME_OFF,
        };

        self.realtime.store(value, Ordering::Relaxed);
    }

    fn realtime_label(&self) -> &'static str {
        if crate::realtime::demoted() {
            return "off";
        }

        match self.realtime.load(Ordering::Relaxed) {
            REALTIME_DIRECT => "direct",
            REALTIME_RTKIT => "rtkit",
            REALTIME_OFF => "off",
            _ => "pending",
        }
    }

    pub fn frame(&self) -> u64 {
        self.frame.load(Ordering::Relaxed)
    }

    pub fn playing(&self) -> bool {
        self.playing.load(Ordering::Relaxed)
    }

    pub fn xruns(&self) -> u64 {
        self.xruns.load(Ordering::Relaxed)
    }

    pub fn device_ok(&self) -> bool {
        self.device_ok.load(Ordering::Relaxed)
    }

    pub fn set_playing(&self, playing: bool) {
        self.playing.store(playing, Ordering::Relaxed);
    }

    pub fn set_device_ok(&self, ok: bool) {
        self.device_ok.store(ok, Ordering::Relaxed);
    }

    pub fn count_xrun(&self) {
        self.xruns.fetch_add(1, Ordering::Relaxed);
    }

    pub fn count_leaked_reclaim(&self) {
        self.leaked_reclaims.fetch_add(1, Ordering::Relaxed);
    }

    pub fn leaked_reclaims(&self) -> u64 {
        self.leaked_reclaims.load(Ordering::Relaxed)
    }

    pub fn set_needs_compaction(&self, needed: bool) {
        self.needs_compaction.store(needed, Ordering::Relaxed);
    }

    pub fn take_needs_compaction(&self) -> bool {
        self.needs_compaction.swap(false, Ordering::Relaxed)
    }

    pub fn mark_reached_end(&self) {
        self.reached_end.store(true, Ordering::Relaxed);
    }

    pub fn take_reached_end(&self) -> bool {
        self.reached_end.swap(false, Ordering::Relaxed)
    }

    pub fn store(
        &self,
        frame: u64,
        meters: &[f32],
        energy: &[f32],
        meter_frames: u64,
        callback_micros: u64,
    ) {
        self.frame.store(frame, Ordering::Relaxed);
        self.callback_micros
            .store(callback_micros, Ordering::Relaxed);
        self.meter_frames.store(meter_frames, Ordering::Relaxed);
        self.meter_count
            .store(meters.len().min(MAX_METERS), Ordering::Relaxed);

        for (index, meter) in meters.iter().take(MAX_METERS).enumerate() {
            self.meters[index].store(meter.to_bits(), Ordering::Relaxed);
        }

        for (index, value) in energy.iter().take(MAX_METERS).enumerate() {
            self.meter_energy[index].store(value.to_bits(), Ordering::Relaxed);
        }
    }

    fn spectrum_snapshot(&self) -> Option<SpectrumSnapshot> {
        if !self.playing() {
            return None;
        }

        self.analyzer.lock().ok()?.read(&self.spectrum)
    }

    pub fn snapshot(&self) -> TelemetrySnapshot {
        let frames = self.meter_frames.load(Ordering::Relaxed).max(1) as f32;
        // Only the current graph's slots: the UI reads master L/R as the last two values.
        let count = self.meter_count.load(Ordering::Relaxed);
        let mut meters = Vec::with_capacity(count);
        let mut meter_rms = Vec::with_capacity(count);
        let tracks = count.saturating_sub(2);
        let track_load = (0..tracks)
            .map(|index| self.track_load[index].load(Ordering::Relaxed) as f32 / 100.0)
            .collect();
        let gain_reduction = (0..tracks)
            .map(|index| f32::from_bits(self.gain_reduction[index].load(Ordering::Relaxed)))
            .collect();

        for index in 0..count {
            meters.push(f32::from_bits(self.meters[index].load(Ordering::Relaxed)));
            meter_rms.push(
                (f32::from_bits(self.meter_energy[index].load(Ordering::Relaxed)) / frames).sqrt(),
            );
        }

        TelemetrySnapshot {
            frame: self.frame(),
            playing: self.playing(),
            xruns: self.xruns(),
            device_ok: self.device_ok(),
            callback_micros: self.callback_micros.load(Ordering::Relaxed),
            meters,
            meter_rms,
            leaked_reclaims: self.leaked_reclaims(),
            plugins: crate::plugin_host::hub().telemetry(),
            load: self.load.read(),
            track_load,
            gain_reduction,
            realtime: self.realtime_label(),
            spectrum: self.spectrum_snapshot(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Telemetry;

    #[test]
    fn snapshot_ends_with_the_master_pair_of_the_live_graph() {
        let telemetry = Telemetry::new();

        telemetry.store(480, &[0.1, 0.2, 0.7, 0.8], &[0.0; 4], 480, 12);

        let snapshot = telemetry.snapshot();

        assert_eq!(snapshot.meters, vec![0.1, 0.2, 0.7, 0.8]);
        assert_eq!(snapshot.meter_rms.len(), 4);
    }

    #[test]
    fn a_parked_transport_reads_as_the_same_view_despite_callback_timing() {
        let telemetry = Telemetry::new();

        telemetry.store(960, &[0.0, 0.0, 0.0], &[0.0; 3], 480, 10);
        let first = telemetry.snapshot();
        telemetry.store(960, &[0.0, 0.0, 0.0], &[0.0; 3], 480, 55);

        assert!(first.same_view(&telemetry.snapshot()));

        telemetry.store(1_440, &[0.0, 0.0, 0.0], &[0.0; 3], 480, 10);

        assert!(!first.same_view(&telemetry.snapshot()));
    }
}
