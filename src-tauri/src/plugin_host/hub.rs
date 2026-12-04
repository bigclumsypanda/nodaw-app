use std::collections::{HashMap, HashSet};

use base64::Engine as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::Duration;

use nodaw_dsp::plugin::ClapPluginParams;
use nodaw_plugin_ipc::client::{cleanup_orphans, default_ring_dir};
use nodaw_plugin_ipc::control::{Command, Reply};
use nodaw_plugin_ipc::process::check_helper;
use nodaw_plugin_ipc::timeouts::Timeouts;

use super::events::{PluginEvent, StartStage};
use super::instance::{Instance, InstanceParts, Reservation};
use super::memory_gate::MemoryGate;
use super::render_modes::RenderModes;
use super::settle::{self, Policy, Settle, SettleSetting};
use super::spawner;
use super::states::StateLibrary;
use super::stream::{Health, Mode, Stream};
use super::supervisor;
use super::warm::WarmPool;

pub const MAX_INSTANCES: usize = 64;

pub const MAX_CRASHES: u32 = 3;

const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

pub struct Prepared {
    pub instance: Arc<Instance>,
    pub token: u64,
    pub desired: Vec<(u32, f64)>,
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginTelemetry {
    pub instance: u64,
    pub plugin_id: String,
    pub node: Option<String>,
    pub blocks: u64,
    pub misses: u64,
    pub crashed: bool,
    pub loading: bool,
    pub latency: u32,
    pub pipeline: u32,
    pub cpu_percent: f32,
    pub overflows: u64,
    pub dropped_notes: u64,
    pub warning: Option<String>,
}

pub struct PluginHub {
    binary: Option<PathBuf>,
    missing: String,
    states: Arc<StateLibrary>,
    ring_dir: PathBuf,
    limit: usize,
    reserved: Arc<AtomicUsize>,
    next_token: AtomicU64,
    next_instance: AtomicU64,
    pub(super) live: Mutex<Vec<Weak<Instance>>>,
    pub(super) crashes: Mutex<HashMap<String, u32>>,
    supervisor: OnceLock<()>,
    settle: Mutex<HashMap<String, SettleSetting>>,
    pub(super) warm: WarmPool,
    pub(super) kept: WarmPool,
    memory: MemoryGate,
    pub render_modes: RenderModes,
}

static HUB: OnceLock<Arc<PluginHub>> = OnceLock::new();

pub fn hub() -> Arc<PluginHub> {
    HUB.get_or_init(|| {
        let ring_dir = default_ring_dir();

        cleanup_orphans(&ring_dir);

        let (binary, missing) = match helper_binary() {
            None => (None, None),
            Some(path) => match check_helper(&path, VERSION_TIMEOUT) {
                Ok(_) => (Some(path), None),
                Err(reason) => {
                    log::error!("{reason}");
                    (None, Some(reason))
                }
            },
        };
        let hub = PluginHub::new(
            binary,
            ring_dir,
            MAX_INSTANCES,
            Arc::new(StateLibrary::default()),
        );

        Arc::new(match missing {
            Some(reason) => hub.unavailable_because(reason),
            None => hub,
        })
    })
    .clone()
}

fn helper_binary() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("NODAW_PLUGIN_HOST") {
        return Some(PathBuf::from(path));
    }

    let name = format!("nodaw-plugin-host{}", std::env::consts::EXE_SUFFIX);
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;

    [dir.join(&name), dir.parent()?.join(&name)]
        .into_iter()
        .find(|path| path.is_file())
}

impl PluginHub {
    pub fn new(
        binary: Option<PathBuf>,
        ring_dir: PathBuf,
        limit: usize,
        states: Arc<StateLibrary>,
    ) -> Self {
        Self {
            binary,
            missing: "the plugin host helper (nodaw-plugin-host) is not installed next to the app"
                .into(),
            states,
            ring_dir,
            limit,
            reserved: Arc::new(AtomicUsize::new(0)),
            next_token: AtomicU64::new(1),
            next_instance: AtomicU64::new(1),
            live: Mutex::new(Vec::new()),
            crashes: Mutex::new(HashMap::new()),
            supervisor: OnceLock::new(),
            settle: Mutex::new(HashMap::new()),
            warm: WarmPool::default(),
            kept: WarmPool::live(),
            memory: MemoryGate::default(),
            render_modes: RenderModes::default(),
        }
    }

    pub fn set_settle(&self, settings: HashMap<String, SettleSetting>) {
        *self.settle.lock().expect("settle") = settings;
    }

    pub fn instantiate(
        self: &Arc<Self>,
        params: &ClapPluginParams,
        mode: Mode,
        instrument: bool,
        claimed: &Mutex<HashSet<u64>>,
    ) -> Result<Prepared, String> {
        self.start_supervisor();

        let crashes = self
            .crashes
            .lock()
            .expect("crashes")
            .get(&params.plugin_id)
            .copied()
            .unwrap_or(0);

        if crashes >= MAX_CRASHES {
            return Err(format!(
                "{} crashed {MAX_CRASHES} times in this session and is not reloaded",
                params.plugin_id
            ));
        }

        let offline_render = self.offline_render(params, mode);
        let identity = identity(params, mode, offline_render);
        let reused = match mode {
            Mode::Live => {
                let mut claimed = claimed.lock().expect("claimed instances");
                let reused = self.reusable(&identity, params.node.as_deref(), &claimed);

                if let Some(instance) = &reused {
                    claimed.insert(instance.id);
                }

                reused
            }
            Mode::Offline => self.warm.take(&identity),
        };
        let instance = match reused {
            Some(instance) => {
                if mode == Mode::Live {
                    starting(params, None, StartStage::Ready);
                }

                instance
            }
            None => {
                let (instance, settle) =
                    self.spawn(params, mode, instrument, identity, offline_render)?;
                let instance = Arc::new(instance);

                match mode {
                    Mode::Live => {
                        if let Some(settle) = settle {
                            settle::watch_live(&instance, settle);
                        }

                        self.kept.keep(&instance);
                    }
                    Mode::Offline => self.warm.keep(&instance),
                }

                self.live
                    .lock()
                    .expect("live")
                    .push(Arc::downgrade(&instance));

                instance
            }
        };

        if mode == Mode::Offline && params.latching {
            instance.health.tainted.store(true, Ordering::Relaxed);
        }

        claimed
            .lock()
            .expect("claimed instances")
            .insert(instance.id);
        *instance.node.lock().expect("node") = params.node.clone();

        Ok(Prepared {
            desired: instance.desired(&params.param_values()),
            token: self.next_token.fetch_add(1, Ordering::Relaxed),
            instance,
        })
    }

    fn reusable(
        &self,
        identity: &str,
        node: Option<&str>,
        claimed: &HashSet<u64>,
    ) -> Option<Arc<Instance>> {
        let live = self.live.lock().expect("live");
        let mut free = live.iter().filter_map(Weak::upgrade).filter(|instance| {
            *instance.identity.lock().expect("identity") == identity
                && !instance.crashed()
                && !claimed.contains(&instance.id)
        });
        let first = free.next()?;

        if first.node().as_deref() == node {
            return Some(first);
        }

        Some(
            free.find(|instance| instance.node().as_deref() == node)
                .unwrap_or(first),
        )
    }

    fn spawn(
        &self,
        params: &ClapPluginParams,
        mode: Mode,
        instrument: bool,
        identity: String,
        offline_render: bool,
    ) -> Result<(Instance, Option<Settle>), String> {
        let binary = self
            .binary
            .as_ref()
            .ok_or_else(|| self.unavailable().to_string())?;
        let reservation = self
            .reserve()
            .ok_or_else(|| format!("at most {} plugin instances run at once", self.limit))?;
        let _starting = self.memory.admit(&params.plugin_id, mode, || {
            self.warm.evict_one() || self.kept.evict_one()
        })?;
        let live = mode == Mode::Live;

        if live {
            starting(params, None, StartStage::Launching);
        }

        let mut helper = spawner::spawn_helper(binary, &self.ring_dir, Path::new(&params.file))?;
        let file = Path::new(&params.file);
        let timeouts = Timeouts::for_file(file);
        let loaded = helper
            .load(file, &params.plugin_id, timeouts.load)
            .map_err(|error| error.to_string())?;

        if live {
            starting(params, Some(&loaded.name), StartStage::Restoring);
        }
        let setting = self
            .settle
            .lock()
            .expect("settle")
            .get(&params.plugin_id)
            .copied()
            .unwrap_or_default();
        let weight = settle::weight(&loaded.name, &loaded.vendor, file);
        let heavy = weight.heavy();
        let settle = Policy::of(setting, weight)
            .filter(|_| instrument)
            .map(|policy| Settle {
                policy,
                pid: helper.pid(),
                realtime: !offline_render,
            });
        let mut request = |command: Command, timeout: Duration| {
            helper
                .request(command, timeout)
                .map_err(|error| error.to_string())
        };

        // Before the state: some samplers load a whole library without streaming in offline mode.
        request(
            Command::SetOffline {
                offline: offline_render,
            },
            timeouts.command,
        )?;

        if let Some(sha256) = &params.state_ref {
            let state = self
                .states
                .get(sha256)
                .ok_or_else(|| format!("plugin state {sha256} is not registered"))?;

            request(
                Command::SetState {
                    state: base64::engine::general_purpose::STANDARD.encode(state.as_slice()),
                },
                timeouts.state_of(state.len(), heavy),
            )?;
        }

        if let Some(preset) = params.preset_to_load() {
            request(
                Command::LoadPreset {
                    file: preset.file.clone(),
                    key: preset.key.clone(),
                },
                timeouts.load,
            )?;
        }

        let mut baseline = values(request(Command::GetParams, timeouts.command)?)?;

        baseline.sort_by_key(|(id, _)| *id);

        for (id, value) in params.param_values() {
            if baseline
                .binary_search_by_key(&id, |(known, _)| *known)
                .is_ok()
            {
                request(Command::SetParam { id, value }, timeouts.command)?;
            }
        }

        request(Command::Activate, timeouts.command)?;

        let Reply::Info { latency, tail } = request(Command::GetInfo, timeouts.command)? else {
            return Err("unexpected reply to getInfo".into());
        };
        let values = values(request(Command::GetParams, timeouts.command)?)?;
        if live {
            starting(params, Some(&loaded.name), StartStage::Ready);
        }

        let ring = helper.take_ring().ok_or("the ring was already taken")?;
        let control = ring.control().map_err(|error| error.to_string())?;
        let health = Arc::new(Health::default());

        health.alive.store(true, Ordering::Release);

        let mut stream = Stream::new(ring, mode, health.clone());

        if let Some(settle) = settle.filter(|_| mode == Mode::Offline) {
            stream.settle_first(settle);
        }

        let instance = Instance::new(InstanceParts {
            id: self.next_instance.fetch_add(1, Ordering::Relaxed),
            plugin_id: params.plugin_id.clone(),
            file: params.file.clone(),
            mode,
            offline_render,
            identity,
            stream,
            latency,
            tail,
            values,
            baseline,
            health,
            ring: control,
            helper,
            node: params.node.clone(),
            reservation,
            timeouts,
        });

        Ok((instance, settle))
    }

    #[cfg(test)]
    pub fn spawned(&self) -> u64 {
        self.next_instance.load(Ordering::Relaxed) - 1
    }

    pub fn forget_warm(&self, params: &ClapPluginParams) {
        self.warm.forget(&identity(
            params,
            Mode::Offline,
            self.offline_render(params, Mode::Offline),
        ));
    }

    fn reserve(&self) -> Option<Reservation> {
        loop {
            if let Some(reservation) = Reservation::take(&self.reserved, self.limit) {
                return Some(reservation);
            }

            if !self.warm.evict_one() && !self.kept.evict_one() {
                return None;
            }
        }
    }

    fn start_supervisor(self: &Arc<Self>) {
        self.supervisor
            .get_or_init(|| supervisor::start(Arc::downgrade(self)));
    }

    pub(super) fn instances(&self) -> Vec<Arc<Instance>> {
        let mut live = self.live.lock().expect("live");

        live.retain(|instance| instance.strong_count() > 0);
        live.iter().filter_map(Weak::upgrade).collect()
    }

    pub fn telemetry(&self) -> Vec<PluginTelemetry> {
        self.instances()
            .iter()
            .map(|instance| telemetry(instance))
            .collect()
    }

    #[cfg(test)]
    pub fn reserved(&self) -> usize {
        self.reserved.load(Ordering::Acquire)
    }

    #[cfg(test)]
    pub fn query_params(
        &self,
        instance: u64,
    ) -> Result<Vec<nodaw_plugin_ipc::control::ParamValue>, String> {
        let instance = self
            .instances()
            .into_iter()
            .find(|candidate| candidate.id == instance)
            .ok_or("no such plugin instance")?;
        let reply = instance
            .control
            .lock()
            .expect("control")
            .request(Command::GetParams, instance.timeouts.command)
            .map_err(|error| error.to_string())?;

        match reply {
            Reply::Params { params } => Ok(params),
            other => Err(format!("unexpected reply {other:?}")),
        }
    }

    #[cfg(test)]
    pub fn set_param(&self, instance: u64, id: u32, value: f64) -> Result<(), String> {
        let instance = self
            .instances()
            .into_iter()
            .find(|candidate| candidate.id == instance)
            .ok_or("no such plugin instance")?;
        let mut helper = instance.control.lock().expect("control");

        helper
            .request(Command::SetParam { id, value }, instance.timeouts.command)
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    pub fn states(&self) -> &Arc<StateLibrary> {
        &self.states
    }

    pub fn binary(&self) -> Option<&Path> {
        self.binary.as_deref()
    }

    pub fn unavailable(&self) -> &str {
        &self.missing
    }

    fn unavailable_because(mut self, reason: String) -> Self {
        self.missing = reason;
        self
    }

    pub fn ring_dir(&self) -> &Path {
        &self.ring_dir
    }

    fn offline_render(&self, params: &ClapPluginParams, mode: Mode) -> bool {
        mode == Mode::Offline
            && self
                .render_modes
                .offline_allowed(&params.plugin_id, &params.file)
    }

    pub fn forgive(&self, plugin_id: &str) {
        self.crashes.lock().expect("crashes").remove(plugin_id);
    }
}

fn starting(params: &ClapPluginParams, name: Option<&str>, stage: StartStage) {
    if let Some(node) = &params.node {
        super::events::emit(PluginEvent::Starting {
            node: node.clone(),
            plugin: params.plugin_id.clone(),
            name: name.map(str::to_owned),
            stage,
        });
    }
}

fn telemetry(instance: &Instance) -> PluginTelemetry {
    let health = &instance.health;
    let stats = instance.ring.stats();
    let real_ns = stats.processed as f64 * super::stream::LATENCY_FRAMES as f64 / 48_000.0 * 1e9;
    let diagnostics = instance.diagnostics.lock().expect("diagnostics");

    PluginTelemetry {
        instance: instance.id,
        plugin_id: instance.plugin_id.clone(),
        node: instance.node.lock().expect("node").clone(),
        blocks: health.blocks.load(Ordering::Relaxed),
        misses: health.misses.load(Ordering::Relaxed),
        crashed: instance.crashed(),
        loading: instance.mode == Mode::Live && health.loading.load(Ordering::Relaxed),
        latency: instance.latency.load(Ordering::Relaxed),
        pipeline: health.pipeline.load(Ordering::Relaxed),
        cpu_percent: if real_ns > 0.0 {
            (stats.busy_ns as f64 / real_ns * 100.0) as f32
        } else {
            0.0
        },
        overflows: health.overflows.load(Ordering::Relaxed),
        dropped_notes: health.dropped_notes.load(Ordering::Relaxed),
        warning: diagnostics.warning.clone(),
    }
}

fn values(reply: Reply) -> Result<Vec<(u32, f64)>, String> {
    match reply {
        Reply::Params { params } => Ok(params
            .into_iter()
            .map(|param| (param.id, param.value))
            .collect()),
        other => Err(format!("unexpected reply to getParams: {other:?}")),
    }
}

fn identity(params: &ClapPluginParams, mode: Mode, offline_render: bool) -> String {
    serde_json::json!({
        "pluginId": params.plugin_id,
        "file": params.file,
        "state": params.state_ref,
        "preset": params.preset_to_load(),
        "offline": mode == Mode::Offline,
        "offlineRender": offline_render,
    })
    .to_string()
}
