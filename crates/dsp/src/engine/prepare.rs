use std::collections::{BTreeMap, BTreeSet};

use crate::engine::graph::INTERNAL_BLOCK_FRAMES;
use crate::engine::track::{EngineInsert, EngineTrack, SidechainTarget};
use crate::plan::{PlanError, RenderPlan, INTERNAL_SAMPLE_RATE};
use crate::traits::EffectFactory;

pub(crate) struct SidechainIndex<'a> {
    pub tracks: &'a BTreeMap<String, u16>,
    pub buses: &'a BTreeMap<&'a str, usize>,
}

impl SidechainIndex<'_> {
    fn resolve(&self, id: &str) -> Option<SidechainTarget> {
        if let Some(track) = self.tracks.get(id) {
            return Some(SidechainTarget::Track(*track));
        }

        self.buses
            .get(id)
            .map(|bus| SidechainTarget::Bus(*bus as u16))
    }
}

pub(crate) fn build_effects(
    factory: &std::sync::Arc<dyn EffectFactory>,
    inserts: &[crate::plan::InsertPlan],
    path: &str,
    sidechains: &SidechainIndex<'_>,
    tempo: &crate::plan::TempoMap,
) -> Result<Vec<EngineInsert>, PlanError> {
    let mut effects = Vec::with_capacity(inserts.len());

    for (index, insert) in inserts.iter().enumerate() {
        let mut effect = factory
            .create(insert, INTERNAL_SAMPLE_RATE as f32)
            .map_err(|message| PlanError::new(format!("{path}[{index}]"), message))?;

        effect.set_tempo_map(tempo);
        let sidechain = match effect.sidechain_source() {
            Some(id) => Some(sidechains.resolve(id).ok_or_else(|| {
                PlanError::new(
                    format!("{path}[{index}]"),
                    format!("unknown sidechain source `{id}`"),
                )
            })?),
            None => None,
        };

        effects.push(EngineInsert::new(effect, sidechain, INTERNAL_BLOCK_FRAMES));
    }

    Ok(effects)
}

pub(crate) fn track_render_order(tracks: &[EngineTrack]) -> Result<Vec<usize>, PlanError> {
    let count = tracks.len();
    let mut targets: Vec<Vec<usize>> = vec![Vec::new(); count];
    let mut indegree = vec![0usize; count];

    for (target, track) in tracks.iter().enumerate() {
        for insert in &track.inserts {
            let Some(SidechainTarget::Track(source)) = insert.sidechain else {
                continue;
            };
            let source = source as usize;

            if source == target {
                return Err(PlanError::new(
                    "sidechain",
                    format!("track `{}` cannot sidechain itself", track.id),
                ));
            }

            targets[source].push(target);
            indegree[target] += 1;
        }
    }

    let mut ready: BTreeSet<usize> = (0..count).filter(|index| indegree[*index] == 0).collect();
    let mut order = Vec::with_capacity(count);

    while let Some(&next) = ready.iter().next() {
        ready.remove(&next);
        order.push(next);

        for &target in &targets[next] {
            indegree[target] -= 1;

            if indegree[target] == 0 {
                ready.insert(target);
            }
        }
    }

    if order.len() != count {
        return Err(PlanError::new(
            "sidechain",
            "sidechain routing must be acyclic",
        ));
    }

    Ok(order)
}

pub(crate) fn bus_index(plan: &RenderPlan) -> BTreeMap<&str, usize> {
    let mut index = BTreeMap::new();

    for (position, bus) in plan.buses.iter().enumerate() {
        index.insert(bus.id.as_str(), position);
    }

    index
}

pub(crate) fn bus_order(
    plan: &RenderPlan,
    index: &BTreeMap<&str, usize>,
) -> Result<Vec<usize>, PlanError> {
    let count = plan.buses.len();
    let mut children: Vec<Vec<usize>> = vec![Vec::new(); count];

    for position in 0..count {
        if let Some(parent) = index.get(plan.buses[position].output.as_str()) {
            children[*parent].push(position);
        }
    }

    let mut state = vec![0u8; count];
    let mut order = Vec::with_capacity(count);

    fn visit(
        position: usize,
        children: &[Vec<usize>],
        state: &mut [u8],
        order: &mut Vec<usize>,
    ) -> Result<(), PlanError> {
        match state[position] {
            1 => {
                return Err(PlanError::new("buses", "bus routing must be acyclic"));
            }
            2 => return Ok(()),
            _ => {}
        }

        state[position] = 1;

        for child in &children[position] {
            visit(*child, children, state, order)?;
        }

        state[position] = 2;
        order.push(position);

        Ok(())
    }

    for position in 0..count {
        visit(position, &children, &mut state, &mut order)?;
    }

    Ok(order)
}
