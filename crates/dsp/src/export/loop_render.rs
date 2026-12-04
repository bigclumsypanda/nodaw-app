use crate::analysis::seam::SeamMetrics;
use crate::analysis::spectrum;
use crate::engine::{chase_events, Engine, OutputMode};
use crate::export::loudness::{calibrated_render, LoudnessCalibration, RenderOutput};
use crate::plan::{AutomationLane, AutomationPoint, PlanEvent, PlanEventKind, RenderPlan};
use crate::traits::EngineFactories;
use std::collections::BTreeMap;

pub const DEFAULT_WARMUP_PERIODS: u32 = 2;
pub const DEFAULT_MAX_PERIODS: u32 = 8;
pub const STEADY_TOLERANCE: f32 = 0.002;
pub const SPECTRAL_BAND_TOLERANCE_DB: f32 = 1.5;
pub const SPECTRAL_LEVEL_TOLERANCE_DB: f32 = 0.3;
pub const CROSSFADE_FRAMES: usize = 240;
pub const MAX_PERIOD_FRAMES: u64 = 48_000 * 120;
pub const MAX_TOTAL_FRAMES: u64 = 48_000 * 600;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LoopPolicy {
    SteadyState,
    Crossfade,
}

#[derive(Clone, Copy, Debug)]
pub struct LoopExportOptions {
    pub warmup_periods: u32,
    pub max_periods: u32,
}

impl Default for LoopExportOptions {
    fn default() -> Self {
        Self {
            warmup_periods: DEFAULT_WARMUP_PERIODS,
            max_periods: DEFAULT_MAX_PERIODS,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct LoopSeam {
    pub junction_delta: f32,
    pub natural_step: f32,
    pub period_rms: f32,
    pub level: f32,
}

pub struct LoopExport {
    pub samples: Vec<f32>,
    pub period_frames: u64,
    pub periods_rendered: u32,
    pub steady_state: bool,
    pub policy: LoopPolicy,
    pub seam: LoopSeam,
}

pub fn render_loop(
    plan: &RenderPlan,
    from_frame: u64,
    period_frames: u64,
    options: LoopExportOptions,
) -> Result<LoopExport, String> {
    render_loop_with_factories(
        plan,
        from_frame,
        period_frames,
        options,
        EngineFactories::default(),
    )
}

pub fn render_loop_with_factories(
    plan: &RenderPlan,
    from_frame: u64,
    period_frames: u64,
    options: LoopExportOptions,
    factories: EngineFactories,
) -> Result<LoopExport, String> {
    if period_frames == 0 || period_frames > MAX_PERIOD_FRAMES {
        return Err(format!(
            "loop period must be 1..{MAX_PERIOD_FRAMES} frames (max 120 s)"
        ));
    }

    let warmup = options.warmup_periods.max(1) as u64;
    let max_periods = options.max_periods.max(1) as u64;
    let total_periods = warmup + max_periods + 1;

    if period_frames * total_periods > MAX_TOTAL_FRAMES {
        return Err(format!(
            "loop render would exceed {MAX_TOTAL_FRAMES} frames (10 minutes)"
        ));
    }

    let loop_plan = build_looped_plan(plan, from_frame, period_frames, total_periods);
    let mut engine = Engine::with_factories(&loop_plan, OutputMode::Export, factories)
        .map_err(|error| error.to_string())?;

    engine.render_tracks_in_parallel();

    engine.chase(&chase_events(plan, from_frame));

    let mut discard = vec![0.0f32; period_frames as usize * 2];

    for _ in 0..warmup {
        engine.process(&mut discard);
    }

    let mut last: Option<Vec<f32>> = None;
    let mut before_last: Option<Vec<f32>> = None;
    let mut rendered = 0u32;
    let mut steady = false;

    for _ in 0..max_periods {
        let mut period = vec![0.0f32; period_frames as usize * 2];

        engine.process(&mut period);
        rendered += 1;

        if let Some(previous_period) = last.as_deref() {
            if periods_match(previous_period, &period) {
                steady = true;
                before_last = last.take();
                last = Some(period);
                break;
            }
        }

        before_last = last.take();
        last = Some(period);
    }

    let last = last.unwrap_or_default();

    if steady {
        let previous_period = before_last.unwrap_or_default();
        let seam = measured_seam(&previous_period, &last);
        let natural_step = joint_step(&previous_period, &last);

        if seam.period_rms <= STEADY_TOLERANCE {
            let level = rms(&last);
            let junction_delta = loop_step(&last);

            return loop_result(
                &engine,
                LoopExport {
                    samples: last,
                    period_frames,
                    periods_rendered: rendered,
                    steady_state: true,
                    policy: LoopPolicy::SteadyState,
                    seam: LoopSeam {
                        junction_delta,
                        natural_step,
                        period_rms: seam.period_rms,
                        level,
                    },
                },
            );
        }

        let mut continuation = vec![0.0f32; period_frames as usize * 2];

        engine.process(&mut continuation);
        rendered += 1;

        let fade = CROSSFADE_FRAMES.min(period_frames as usize / 4).max(1);
        let samples = crossfade_start(&last, &continuation, fade);

        return loop_result(
            &engine,
            LoopExport {
                seam: LoopSeam {
                    junction_delta: loop_step(&samples),
                    natural_step: joint_step(&last, &continuation),
                    period_rms: seam.period_rms,
                    level: rms(&samples),
                },
                samples,
                period_frames,
                periods_rendered: rendered,
                steady_state: true,
                policy: LoopPolicy::Crossfade,
            },
        );
    }

    let mut continuation = vec![0.0f32; period_frames as usize * 2];

    engine.process(&mut continuation);
    rendered += 1;

    let fade = CROSSFADE_FRAMES.min(period_frames as usize / 4).max(1);
    let samples = crossfade_start(&last, &continuation, fade);
    let periods = before_last.as_ref().map_or_else(
        || relative_period_rms(&last, &continuation),
        |previous_period| relative_period_rms(previous_period, &last),
    );

    if let Some(failure) = engine.failure() {
        return Err(format!("render failed: {failure}"));
    }

    Ok(LoopExport {
        seam: LoopSeam {
            junction_delta: loop_step(&samples),
            natural_step: joint_step(&last, &continuation),
            period_rms: periods,
            level: rms(&samples),
        },
        samples,
        period_frames,
        periods_rendered: rendered,
        steady_state: false,
        policy: LoopPolicy::Crossfade,
    })
}

pub fn render_loop_calibrated_with_factories(
    plan: &RenderPlan,
    from_frame: u64,
    period_frames: u64,
    options: LoopExportOptions,
    target_lufs: Option<f32>,
    factories: EngineFactories,
) -> Result<(LoopExport, LoudnessCalibration), String> {
    calibrated_render(plan, target_lufs, |plan| {
        render_loop_with_factories(plan, from_frame, period_frames, options, factories.clone())
    })
}

impl RenderOutput for LoopExport {
    fn samples(&self) -> &[f32] {
        &self.samples
    }
}

fn periods_match(previous: &[f32], current: &[f32]) -> bool {
    let rms_difference = relative_period_rms(previous, current);

    if rms_difference <= STEADY_TOLERANCE {
        return true;
    }

    let previous_bands = spectrum::band_energies(previous, 48_000.0);
    let current_bands = spectrum::band_energies(current, 48_000.0);
    let level_difference = (db(rms(previous)) - db(rms(current))).abs();

    if level_difference > SPECTRAL_LEVEL_TOLERANCE_DB {
        return false;
    }

    previous_bands
        .iter()
        .zip(current_bands.iter())
        .all(|(left, right)| (left - right).abs() <= SPECTRAL_BAND_TOLERANCE_DB)
}

fn build_looped_plan(
    plan: &RenderPlan,
    from_frame: u64,
    period_frames: u64,
    periods: u64,
) -> RenderPlan {
    let end = from_frame.saturating_add(period_frames);
    let (window, boundary) = section_events(plan, from_frame, end);
    let mut events: Vec<PlanEvent> = Vec::new();
    let mut automation: Vec<AutomationLane> = Vec::new();

    for index in 0..periods {
        let shift = index * period_frames;

        if index > 0 {
            for kind in &boundary {
                events.push(PlanEvent {
                    frame: shift,
                    kind: kind.clone(),
                });
            }
        }

        for (frame, kind) in &window {
            events.push(PlanEvent {
                frame: shift + (frame - from_frame),
                kind: kind.clone(),
            });
        }

        for lane in &plan.automation {
            let points: Vec<AutomationPoint> = lane
                .points
                .iter()
                .filter(|point| point.frame >= from_frame && point.frame < end)
                .map(|point| AutomationPoint {
                    frame: point.frame - from_frame + shift,
                    value: point.value,
                    shape: point.shape,
                })
                .collect();

            if !points.is_empty() {
                automation.push(AutomationLane {
                    track: lane.track.clone(),
                    scope: lane.scope,
                    target: lane.target,
                    points,
                });
            }
        }
    }

    RenderPlan {
        duration_frames: period_frames * periods,
        events,
        automation,
        hash: format!("{}#loop{period_frames}x{periods}", plan.hash),
        ..plan.clone()
    }
}

fn section_events(
    plan: &RenderPlan,
    from_frame: u64,
    end: u64,
) -> (Vec<(u64, PlanEventKind)>, Vec<PlanEventKind>) {
    let mut window: Vec<(u64, PlanEventKind)> = Vec::new();
    let mut boundary: Vec<PlanEventKind> = Vec::new();
    let mut active: BTreeMap<(String, u64), u8> = BTreeMap::new();

    for event in &plan.events {
        if event.frame < from_frame {
            apply_state(&mut active, &event.kind);
        } else if event.frame < end {
            apply_state(&mut active, &event.kind);
            window.push((event.frame, event.kind.clone()));
        } else if event.frame == end {
            apply_state(&mut active, &event.kind);
            boundary.push(event.kind.clone());
        } else {
            break;
        }
    }

    for ((track, id), pitch) in &active {
        boundary.push(PlanEventKind::NoteOff {
            track: track.clone(),
            id: *id,
            pitch: *pitch,
        });
    }

    (window, boundary)
}

fn apply_state(active: &mut BTreeMap<(String, u64), u8>, kind: &PlanEventKind) {
    match kind {
        PlanEventKind::NoteOn {
            track, id, pitch, ..
        } => {
            active.insert((track.clone(), *id), *pitch);
        }
        PlanEventKind::NoteOff { track, id, .. } => {
            active.remove(&(track.clone(), *id));
        }
        _ => {}
    }
}

fn measured_seam(previous: &[f32], last: &[f32]) -> SeamMetrics {
    let mut pair = previous.to_vec();

    pair.extend_from_slice(last);

    crate::analysis::seam::seam(&pair, last.len() / 2).unwrap_or(SeamMetrics {
        delta: 0.0,
        derivative_delta: 0.0,
        period_rms: relative_period_rms(previous, last),
        level: rms(last),
    })
}

fn joint_step(first: &[f32], second: &[f32]) -> f32 {
    let mut step = 0.0f32;

    for channel in 0..2 {
        let tail = first
            .get(first.len().saturating_sub(2) + channel)
            .copied()
            .unwrap_or(0.0);
        let head = second.get(channel).copied().unwrap_or(0.0);

        step = step.max((head - tail).abs());
    }

    step
}

fn loop_step(samples: &[f32]) -> f32 {
    let mut step = 0.0f32;

    for channel in 0..2 {
        let tail = samples
            .get(samples.len().saturating_sub(2) + channel)
            .copied()
            .unwrap_or(0.0);
        let head = samples.get(channel).copied().unwrap_or(0.0);

        step = step.max((head - tail).abs());
    }

    step
}

fn relative_period_rms(a: &[f32], b: &[f32]) -> f32 {
    let mut difference = 0.0f32;
    let mut level = 0.0f32;

    for (left, right) in a.iter().zip(b.iter()) {
        difference += (left - right) * (left - right);
        level += right * right;
    }

    if level <= 0.0 {
        return 0.0;
    }

    libm::sqrtf(difference / level)
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    libm::sqrtf(samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32)
}

fn db(value: f32) -> f32 {
    if value <= 1.0e-9 {
        return -180.0;
    }

    20.0 * libm::log10f(value)
}

fn crossfade_start(period: &[f32], next: &[f32], fade: usize) -> Vec<f32> {
    let mut out = period.to_vec();
    let length = period.len();

    for (index, sample) in out.iter_mut().take(fade.min(length)).enumerate() {
        let t = 1.0 - index as f32 / fade as f32;
        let target = index.min(next.len().saturating_sub(1));

        *sample = *sample * (1.0 - t) + next[target] * t;
    }

    out
}

fn loop_result(engine: &Engine, export: LoopExport) -> Result<LoopExport, String> {
    match engine.failure() {
        Some(failure) => Err(format!("render failed: {failure}")),
        None => Ok(export),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(seed: u32, frames: usize) -> Vec<f32> {
        let mut state = seed;
        let mut samples = Vec::with_capacity(frames * 2);

        for _ in 0..frames * 2 {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            samples.push((state >> 8) as f32 / 8_388_608.0 - 1.0);
        }

        samples
    }

    #[test]
    fn noise_realizations_match_spectrally_but_not_sample_wise() {
        let a = noise(0x1234_5678, 24_000);
        let b = noise(0x9e37_79b9, 24_000);

        assert!(
            relative_period_rms(&a, &b) > 0.5,
            "independent noise matched sample-wise"
        );
        assert!(
            periods_match(&a, &b),
            "independent noise should match spectrally"
        );
    }

    #[test]
    fn a_tone_does_not_match_noise_spectrally() {
        let tone: Vec<f32> = (0..48_000)
            .flat_map(|index| {
                let value =
                    libm::sinf(core::f32::consts::TAU * 440.0 * index as f32 / 48_000.0) * 0.5;

                [value, value]
            })
            .collect();
        let a = noise(0x1111_1111, 24_000);

        assert!(!periods_match(&tone, &a));
    }
}
