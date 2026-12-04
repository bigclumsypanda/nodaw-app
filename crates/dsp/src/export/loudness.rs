use crate::analysis::loudness;
use crate::export::wav::quantized_samples;
use crate::fx::loudness::{LoudnessGainParams, LOUDNESS_GAIN, MAX_GAIN_DB, MIN_GAIN_DB};
use crate::plan::RenderPlan;

pub const CALIBRATION_EPSILON_DB: f32 = 0.05;

pub const SECOND_STEP_THRESHOLD_LUFS: f32 = 0.5;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LoudnessCalibration {
    pub before_gain_db: Option<f32>,
    pub after_gain_db: Option<f32>,
    pub measured_lufs: Option<f32>,
    pub target_lufs: Option<f32>,
    pub recalibrated: bool,
}

impl LoudnessCalibration {
    pub fn correction_db(&self) -> Option<f32> {
        match (self.before_gain_db, self.after_gain_db) {
            (Some(before), Some(after)) => Some(after - before),
            _ => None,
        }
    }
}

pub trait RenderOutput {
    fn samples(&self) -> &[f32];
}

impl RenderOutput for Vec<f32> {
    fn samples(&self) -> &[f32] {
        self
    }
}

pub fn master_loudness_gain(plan: &RenderPlan) -> Option<f32> {
    plan.master
        .inserts
        .iter()
        .find(|insert| insert.kind == LOUDNESS_GAIN)
        .and_then(|insert| serde_json::from_value::<LoudnessGainParams>(insert.params.clone()).ok())
        .map(|params| params.gain_db)
}

pub fn set_master_loudness_gain(plan: &mut RenderPlan, gain_db: f32) -> bool {
    let Some(insert) = plan
        .master
        .inserts
        .iter_mut()
        .find(|insert| insert.kind == LOUDNESS_GAIN)
    else {
        return false;
    };

    insert.params = serde_json::to_value(LoudnessGainParams { gain_db })
        .expect("loudness gain params serialize");

    true
}

fn corrected_gain_db(current_gain_db: f32, measured_lufs: f32, target_lufs: f32) -> f32 {
    (current_gain_db + (target_lufs - measured_lufs)).clamp(MIN_GAIN_DB, MAX_GAIN_DB)
}

fn calibrated_plan(
    plan: &RenderPlan,
    measured_lufs: Option<f32>,
    target_lufs: f32,
) -> Option<RenderPlan> {
    let current_gain_db = master_loudness_gain(plan)?;
    let next_gain_db = corrected_gain_db(current_gain_db, measured_lufs?, target_lufs);

    if (next_gain_db - current_gain_db).abs() <= CALIBRATION_EPSILON_DB {
        return None;
    }

    let mut corrected = plan.clone();

    set_master_loudness_gain(&mut corrected, next_gain_db);

    Some(corrected)
}

fn finished_lufs(samples: &[f32]) -> Option<f32> {
    loudness::measure(&quantized_samples(samples), 48_000.0).integrated_lufs
}

pub fn calibrated_render<T, R>(
    plan: &RenderPlan,
    target_lufs: Option<f32>,
    mut render: R,
) -> Result<(T, LoudnessCalibration), String>
where
    T: RenderOutput,
    R: FnMut(&RenderPlan) -> Result<T, String>,
{
    let first = render(plan)?;
    let before_gain_db = master_loudness_gain(plan);
    let mut calibration = LoudnessCalibration {
        before_gain_db,
        after_gain_db: before_gain_db,
        measured_lufs: None,
        target_lufs: None,
        recalibrated: false,
    };

    let Some(target) = target_lufs.filter(|target| target.is_finite()) else {
        return Ok((first, calibration));
    };

    calibration.target_lufs = Some(target);
    calibration.measured_lufs = finished_lufs(first.samples());

    let Some(corrected_plan) = calibrated_plan(plan, calibration.measured_lufs, target) else {
        return Ok((first, calibration));
    };
    let second = render(&corrected_plan)?;

    calibration.after_gain_db = master_loudness_gain(&corrected_plan);
    calibration.recalibrated = true;

    let Some(missed_lufs) = finished_lufs(second.samples()) else {
        return Ok((second, calibration));
    };

    if (missed_lufs - target).abs() <= SECOND_STEP_THRESHOLD_LUFS {
        return Ok((second, calibration));
    }

    let Some(third_plan) = calibrated_plan(&corrected_plan, Some(missed_lufs), target) else {
        return Ok((second, calibration));
    };
    let third = render(&third_plan)?;

    calibration.after_gain_db = master_loudness_gain(&third_plan);

    Ok((third, calibration))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan::RenderPlan;
    use std::cell::Cell;

    fn plan_with_gain(gain_db: f32) -> RenderPlan {
        let mut plan = crate::testing::fixture_plan();

        plan.master.inserts = vec![crate::plan::InsertPlan {
            kind: LOUDNESS_GAIN.into(),
            params: serde_json::to_value(LoudnessGainParams { gain_db }).expect("params"),
        }];

        plan
    }

    fn sine_at_lufs(lufs: f32) -> Vec<f32> {
        let amplitude = 10f32.powf((lufs + 0.691) / 20.0);

        (0..48_000)
            .flat_map(|index| {
                let value = amplitude
                    * libm::sinf(core::f32::consts::TAU * 1_000.0 * index as f32 / 48_000.0);

                [value, value]
            })
            .collect()
    }

    #[test]
    fn reads_and_writes_the_mastering_loudness_gain() {
        let mut plan = plan_with_gain(-3.0);

        assert_eq!(master_loudness_gain(&plan), Some(-3.0));
        assert!(set_master_loudness_gain(&mut plan, 2.5));
        assert_eq!(master_loudness_gain(&plan), Some(2.5));

        plan.master.inserts.clear();

        assert_eq!(master_loudness_gain(&plan), None);
        assert!(!set_master_loudness_gain(&mut plan, 1.0));
    }

    #[test]
    fn correction_moves_to_the_target_within_the_stage_bounds() {
        assert!((corrected_gain_db(0.0, -17.1, -14.0) - 3.1).abs() < 1.0e-5);
        assert!((corrected_gain_db(-2.0, -13.0, -14.0) - -3.0).abs() < 1.0e-5);
        assert_eq!(corrected_gain_db(23.0, -20.0, -14.0), MAX_GAIN_DB);
        assert_eq!(corrected_gain_db(-23.0, -6.0, -14.0), MIN_GAIN_DB);
    }

    #[test]
    fn a_second_step_closes_a_miss_the_first_leaves() {
        let plan = plan_with_gain(0.0);
        let calls = Cell::new(0);

        let (samples, calibration) = calibrated_render(&plan, Some(-14.0), |plan| {
            calls.set(calls.get() + 1);

            let gain = master_loudness_gain(plan).unwrap_or(0.0);

            Ok(sine_at_lufs(-20.0 + gain * 0.9))
        })
        .expect("synthetic render");

        assert_eq!(calls.get(), 3, "the second step did not run");
        assert!(calibration.recalibrated);
        assert!(
            (finished_lufs(&samples).unwrap_or(f32::NAN) - -14.0).abs() < 0.25,
            "final loudness {:.2} LUFS",
            finished_lufs(&samples).unwrap_or(f32::NAN)
        );
        assert!(
            calibration.correction_db().unwrap_or(f32::NAN) > 5.5,
            "correction {:.2} dB",
            calibration.correction_db().unwrap_or(f32::NAN)
        );
    }

    #[test]
    fn a_render_already_on_target_is_not_rerendered() {
        let plan = plan_with_gain(0.0);
        let on_target = sine_at_lufs(-20.0);
        let target = finished_lufs(&on_target).expect("the synthetic sine measures");
        let calls = Cell::new(0);

        let (_, calibration) = calibrated_render(&plan, Some(target), |_| {
            calls.set(calls.get() + 1);

            Ok(on_target.clone())
        })
        .expect("synthetic render");

        assert_eq!(calls.get(), 1);
        assert!(!calibration.recalibrated);
        assert_eq!(calibration.after_gain_db, Some(0.0));
    }
}
