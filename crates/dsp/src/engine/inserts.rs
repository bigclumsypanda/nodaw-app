use crate::engine::graph::EngineInner;
use crate::engine::Reclaimed;
use crate::plan::{InsertParamsUpdate, InsertPlan, InsertScope, RenderPlan, INTERNAL_SAMPLE_RATE};
use crate::traits::{Effect, EffectFactory};

// Plugin effects never change in place: the plugin host owns the instance and rebuilds proxies on a swap.
const PLUGIN_EFFECT_KIND: &str = "clapFx";

const AMP_KIND: &str = "amp";

pub struct PreparedInsert {
    scope: InsertScope,
    owner: usize,
    index: usize,
    effect: Option<Box<dyn Effect>>,
}

#[derive(Debug)]
pub struct NeedsSwap(pub String);

// Every update is applied, even one equal to the snapshot: a dropped update must not leave the engine behind.
pub fn prepare_insert_updates(
    plan: &RenderPlan,
    updates: &[InsertParamsUpdate],
    factory: &dyn EffectFactory,
) -> Result<Vec<PreparedInsert>, NeedsSwap> {
    let mut prepared = Vec::with_capacity(updates.len());

    for update in updates {
        let old = plan
            .insert(update.scope, &update.owner, update.index)
            .ok_or_else(|| {
                NeedsSwap(format!("no insert {} of `{}`", update.index, update.owner))
            })?;

        if old.kind == PLUGIN_EFFECT_KIND {
            return Err(NeedsSwap("a plugin effect changes through a swap".into()));
        }

        let next = InsertPlan {
            kind: old.kind.clone(),
            params: update.params.clone(),
        };
        let mut effect = build(factory, &next)?;
        let same_sidechain = old.params.get("sidechain") == update.params.get("sidechain");

        if !same_sidechain || !same_latency(factory, old, effect.as_ref())? {
            return Err(NeedsSwap(format!(
                "`{}` changes its latency or sidechain",
                old.kind
            )));
        }

        effect.set_tempo_map(&plan.tempo_map);
        prepared.push(PreparedInsert {
            scope: update.scope,
            owner: owner_index(plan, update)?,
            index: update.index as usize,
            effect: Some(effect),
        });
    }

    Ok(prepared)
}

fn same_latency(
    factory: &dyn EffectFactory,
    old: &InsertPlan,
    next: &dyn Effect,
) -> Result<bool, NeedsSwap> {
    if next.latency_frames() == 0 && old.kind != AMP_KIND {
        return Ok(true);
    }

    Ok(build(factory, old)?.latency_frames() == next.latency_frames())
}

fn build(factory: &dyn EffectFactory, insert: &InsertPlan) -> Result<Box<dyn Effect>, NeedsSwap> {
    factory
        .create(insert, INTERNAL_SAMPLE_RATE as f32)
        .map_err(|message| NeedsSwap(format!("`{}`: {message}", insert.kind)))
}

fn owner_index(plan: &RenderPlan, update: &InsertParamsUpdate) -> Result<usize, NeedsSwap> {
    let found = match update.scope {
        InsertScope::Track => plan
            .tracks
            .iter()
            .position(|track| track.id == update.owner),
        InsertScope::Bus => plan.buses.iter().position(|bus| bus.id == update.owner),
        InsertScope::Master => Some(0),
    };

    found.ok_or_else(|| NeedsSwap(format!("unknown owner `{}`", update.owner)))
}

pub(crate) fn apply_insert_updates(
    inner: &mut EngineInner,
    mut prepared: Vec<PreparedInsert>,
) -> Reclaimed {
    let mut crossfades = 0;

    for update in &mut prepared {
        let inserts = match update.scope {
            InsertScope::Track => inner
                .tracks
                .get_mut(update.owner)
                .map(|track| &mut track.inserts),
            InsertScope::Bus => inner
                .buses
                .get_mut(update.owner)
                .map(|bus| &mut bus.inserts),
            InsertScope::Master => Some(&mut inner.master.inserts),
        };
        let slot = inserts.and_then(|inserts| inserts.get_mut(update.index));

        if let (Some(slot), Some(effect)) = (slot, update.effect.take()) {
            let had_previous = slot.has_previous();

            update.effect = slot.replace(effect);
            crossfades += u32::from(slot.has_previous() && !had_previous);
        }
    }

    inner.faded_pending += crossfades;

    Reclaimed::Inserts(prepared)
}

pub fn write_params(plan: &mut RenderPlan, updates: &[InsertParamsUpdate]) {
    plan.apply(&crate::plan::PlanDiff::SetInsertParams {
        updates: updates.to_vec(),
    });
}

pub fn apply_to_engine(
    engine: &mut crate::engine::Engine,
    plan: &mut RenderPlan,
    updates: &[InsertParamsUpdate],
    factories: crate::traits::EngineFactories,
) -> Result<(), crate::engine::EngineError> {
    match prepare_insert_updates(plan, updates, factories.effects.as_ref()) {
        Ok(prepared) => {
            drop(engine.apply_prepared(crate::engine::PreparedDiff::inserts(prepared)));
            write_params(plan, updates);
        }
        Err(NeedsSwap(_)) => {
            write_params(plan, updates);

            let prepared = crate::engine::Engine::prepare_with(plan, factories)?;
            let at_frame = engine.frame();

            drop(engine.swap(prepared, at_frame));
        }
    }

    Ok(())
}
