use std::collections::HashSet;
use std::sync::{Arc, Mutex, OnceLock};

use nodaw_dsp::clip::{ClipInstrument, CLIP};
use nodaw_dsp::plan::{InsertPlan, InstrumentPlan};
use nodaw_dsp::plugin::{
    ClapPluginParams, UnavailableEffect, UnavailableInstrument, CLAP, CLAP_FX,
};
use nodaw_dsp::stem::{StemInstrument, StemParams, STEM};
use nodaw_dsp::traits::{Effect, EffectFactory, EngineFactories, Instrument, InstrumentFactory};
use nodaw_dsp::vinyl::{VinylInstrument, VINYL};

use super::frozen::FrozenStore;
use super::hub::{hub, PluginHub, Prepared};
use super::proxy::{ClapEffect, ClapInstrument};
use super::stream::Mode;
use crate::render_ahead::{BounceStore, StreamedStem};

#[derive(Clone)]
pub struct Plugins {
    pub hub: Arc<PluginHub>,
    pub frozen: Arc<FrozenStore>,
    pub takes: Arc<FrozenStore>,
    pub bounced: Arc<BounceStore>,
}

static FROZEN: OnceLock<Arc<FrozenStore>> = OnceLock::new();
static TAKES: OnceLock<Arc<FrozenStore>> = OnceLock::new();
static BOUNCED: OnceLock<Arc<BounceStore>> = OnceLock::new();

const TAKE_CLIPS_BUDGET_BYTES: u64 = 2 << 30;

pub fn init_frozen_store(cache_dir: &std::path::Path) {
    let _ = FROZEN.set(Arc::new(FrozenStore::new(cache_dir)));
    let _ = TAKES.set(Arc::new(FrozenStore::takes(cache_dir)));
    let _ = BOUNCED.set(Arc::new(BounceStore::new(cache_dir)));

    super::hub()
        .render_modes
        .keep_in(cache_dir.join("plugins").join("render-modes.json"));

    let takes = take_clips();
    let bounced = bounced_tracks();
    let _ = std::thread::Builder::new()
        .name("nodaw-take-prune".into())
        .spawn(move || {
            let freed = crate::background::run(crate::background::Priority::Low, || {
                takes.prune(TAKE_CLIPS_BUDGET_BYTES) + bounced.prune_to_disk()
            });

            if freed > 0 {
                log::info!("pruned {freed} bytes of prepared take clips and tracks");
            }
        });
}

pub fn bounced_tracks() -> Arc<BounceStore> {
    BOUNCED
        .get_or_init(|| Arc::new(BounceStore::new(&std::env::temp_dir().join("nodaw-cache"))))
        .clone()
}

pub fn take_clips() -> Arc<FrozenStore> {
    TAKES
        .get_or_init(|| {
            Arc::new(FrozenStore::takes(
                &std::env::temp_dir().join("nodaw-cache"),
            ))
        })
        .clone()
}

pub fn plugins() -> Plugins {
    let frozen = FROZEN
        .get_or_init(|| Arc::new(FrozenStore::new(&std::env::temp_dir().join("nodaw-cache"))))
        .clone();

    Plugins {
        hub: hub(),
        frozen,
        takes: take_clips(),
        bounced: bounced_tracks(),
    }
}

pub fn wrap(factories: EngineFactories, plugins: &Plugins, mode: Mode) -> EngineFactories {
    let claimed = Arc::new(Mutex::new(HashSet::new()));

    EngineFactories {
        instruments: Arc::new(PluginInstrumentFactory {
            inner: factories.instruments,
            plugins: plugins.clone(),
            mode,
            claimed: claimed.clone(),
        }),
        effects: Arc::new(PluginEffectFactory {
            inner: factories.effects,
            hub: plugins.hub.clone(),
            mode,
            claimed,
        }),
    }
}

fn prepare(
    hub: &Arc<PluginHub>,
    params: &ClapPluginParams,
    mode: Mode,
    instrument: bool,
    claimed: &Mutex<HashSet<u64>>,
) -> Result<Prepared, String> {
    let result = match mode {
        Mode::Live => hub.instantiate(params, mode, instrument, claimed),
        Mode::Offline => hub.instantiate(params, mode, instrument, &Mutex::default()),
    };

    result.map_err(|message| {
        log::warn!("plugin {} unavailable: {message}", params.plugin_id);

        format!("plugin {} is unavailable: {message}", params.plugin_id)
    })
}

struct PluginInstrumentFactory {
    inner: Arc<dyn InstrumentFactory>,
    plugins: Plugins,
    mode: Mode,
    claimed: Arc<Mutex<HashSet<u64>>>,
}

impl InstrumentFactory for PluginInstrumentFactory {
    fn creates_side_by_side(&self, _kind: &str) -> bool {
        true
    }

    fn sample(&self, path: &str) -> Result<Arc<nodaw_dsp::sampler::wav::SampleData>, String> {
        if path.starts_with("@takes/") {
            return self.plugins.takes.load(path);
        }

        self.inner.sample(path)
    }

    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind == STEM {
            return self.frozen_stem(plan, sample_rate);
        }

        if plan.kind == CLIP {
            let takes = &self.plugins.takes;
            let clip = ClipInstrument::load(plan, |path| {
                if path.starts_with("@takes/") {
                    return takes.load(path);
                }

                nodaw_dsp::sampler::library::PackFileLibrary::sample(path)
                    .ok_or_else(|| format!("clip `{path}` is not registered"))
            })?;

            return Ok(Box::new(clip));
        }

        if plan.kind == VINYL {
            let deck = VinylInstrument::load(plan, |path| self.sample(path), self.inner.as_ref())?;

            return Ok(Box::new(deck));
        }

        if plan.kind != CLAP {
            return self.inner.create(plan, sample_rate);
        }

        let params = ClapPluginParams::parse(&plan.params)?;

        match prepare(&self.plugins.hub, &params, self.mode, true, &self.claimed) {
            Ok(prepared) => Ok(Box::new(ClapInstrument::new(
                prepared.instance,
                prepared.token,
                prepared.desired,
                plan.gain_db,
                params.note_channels.clone(),
            ))),
            Err(reason) if self.mode == Mode::Offline => {
                Ok(Box::new(UnavailableInstrument::failed(reason)))
            }
            Err(_) => Ok(Box::new(UnavailableInstrument::default())),
        }
    }
}

impl PluginInstrumentFactory {
    fn frozen_stem(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: StemParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("stem params: {error}"))?;

        if self.plugins.bounced.owns(&params.path) {
            return Ok(Box::new(StreamedStem::new(
                self.plugins.bounced.map(&params.path)?,
                plan.gain_db,
                self.mode == Mode::Offline,
            )));
        }

        if !params.path.starts_with("@frozen/") {
            return self.inner.create(plan, sample_rate);
        }

        Ok(Box::new(StemInstrument::new(
            self.plugins.frozen.load(&params.path)?,
            plan.gain_db,
        )))
    }
}

struct PluginEffectFactory {
    inner: Arc<dyn EffectFactory>,
    hub: Arc<PluginHub>,
    mode: Mode,
    claimed: Arc<Mutex<HashSet<u64>>>,
}

impl EffectFactory for PluginEffectFactory {
    fn create(&self, plan: &InsertPlan, sample_rate: f32) -> Result<Box<dyn Effect>, String> {
        if plan.kind != CLAP_FX {
            return self.inner.create(plan, sample_rate);
        }

        let params = ClapPluginParams::parse(&plan.params)?;

        match prepare(&self.hub, &params, self.mode, false, &self.claimed) {
            Ok(prepared) => Ok(Box::new(ClapEffect::new(
                prepared.instance,
                prepared.token,
                prepared.desired,
                params.gain_db,
            ))),
            Err(reason) if self.mode == Mode::Offline => {
                Ok(Box::new(UnavailableEffect::failed(reason)))
            }
            Err(_) => Ok(Box::new(UnavailableEffect::default())),
        }
    }
}
