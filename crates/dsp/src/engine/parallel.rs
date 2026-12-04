use crate::engine::mix::{render_track, TrackBlock};
use crate::engine::track::{EngineTrack, TrackLane};
use crate::plan::{PlanError, RenderPlan, INTERNAL_SAMPLE_RATE};
use crate::traits::{EngineFactories, Instrument};

pub(crate) type TrackParts<I> = (Box<dyn Instrument>, I);

pub(crate) fn create_tracks<I: Send>(
    plan: &RenderPlan,
    factories: &EngineFactories,
    inserts: impl Fn(usize, &crate::plan::TrackPlan) -> Result<I, PlanError> + Sync + Send,
) -> Result<Vec<TrackParts<I>>, PlanError> {
    let create = |(position, track): (usize, &crate::plan::TrackPlan)| {
        let instrument = factories
            .instruments
            .create(&track.instrument, INTERNAL_SAMPLE_RATE as f32)
            .map_err(|message| PlanError::new(format!("tracks[{position}].instrument"), message))?;

        Ok((instrument, inserts(position, track)?))
    };
    let serial = plan.tracks.iter().any(|track| {
        !factories
            .instruments
            .creates_side_by_side(&track.instrument.kind)
    });

    side_by_side(&plan.tracks, !serial, create)
}

pub(crate) fn side_by_side<T: Sync, R: Send>(
    items: &[T],
    parallel: bool,
    job: impl Fn((usize, &T)) -> Result<R, PlanError> + Sync + Send,
) -> Result<Vec<R>, PlanError> {
    #[cfg(not(target_arch = "wasm32"))]
    if parallel {
        use rayon::prelude::*;

        return items.par_iter().enumerate().map(&job).collect();
    }

    let _ = parallel;

    items.iter().enumerate().map(job).collect()
}

pub(crate) fn renders_independently(inserts: &[crate::engine::track::EngineInsert]) -> bool {
    !inserts.iter().any(|insert| {
        matches!(
            insert.sidechain,
            Some(crate::engine::track::SidechainTarget::Track(_))
        )
    })
}

struct TrackJob<'a> {
    track: &'a mut EngineTrack,
    lane: &'a mut TrackLane,
    meter: &'a mut f32,
    energy: &'a mut f32,
    input: TrackBlock<'a>,
}

impl TrackJob<'_> {
    fn run(self) {
        render_track(
            self.track,
            self.lane,
            &self.input,
            (self.meter, self.energy),
            None,
        );
    }
}

pub(crate) fn render_independent_tracks<'a>(
    tracks: &'a mut [EngineTrack],
    lanes: &'a mut [TrackLane],
    meters: &'a mut [f32],
    energy: &'a mut [f32],
    input: impl Fn(usize) -> TrackBlock<'a>,
) {
    let jobs: Vec<TrackJob<'a>> = tracks
        .iter_mut()
        .zip(lanes.iter_mut())
        .zip(meters.iter_mut().zip(energy.iter_mut()))
        .enumerate()
        .filter(|(_, ((_, lane), _))| lane.independent)
        .map(|(index, ((track, lane), (meter, energy)))| TrackJob {
            track,
            lane,
            meter,
            energy,
            input: input(index),
        })
        .collect();

    run(jobs);
}

#[cfg(not(target_arch = "wasm32"))]
fn run(mut jobs: Vec<TrackJob<'_>>) {
    let Some(first) = jobs.pop() else {
        return;
    };

    let cancel = crate::offline_cancel::InheritedCancel::current();

    rayon::scope(|scope| {
        for job in jobs {
            scope.spawn(move |_| {
                let _cancel = cancel.enter();

                job.run();
            });
        }

        let _cancel = cancel.enter();

        first.run();
    });
}

#[cfg(target_arch = "wasm32")]
fn run(jobs: Vec<TrackJob<'_>>) {
    for job in jobs {
        job.run();
    }
}
