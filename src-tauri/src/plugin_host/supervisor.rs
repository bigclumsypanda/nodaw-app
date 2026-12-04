use std::sync::atomic::Ordering;
use std::sync::Weak;
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::control::Notice;

use super::events::{emit, PluginEvent};
use super::hub::PluginHub;
use super::instance::Instance;

const PERIOD: Duration = Duration::from_millis(20);
const WARNING_PERIOD: Duration = Duration::from_secs(1);

pub fn start(hub: Weak<PluginHub>) {
    let spawned = std::thread::Builder::new()
        .name("plugin-supervisor".into())
        .spawn(move || {
            let mut last_warning = Instant::now();

            while let Some(hub) = hub.upgrade() {
                let warn = last_warning.elapsed() >= WARNING_PERIOD;

                for instance in hub.instances() {
                    supervise(&hub, &instance, warn);
                }

                hub.warm.prune();
                hub.kept.prune();
                super::editors::refresh_editor_open(&hub);

                if warn {
                    last_warning = Instant::now();
                }

                drop(hub);
                std::thread::sleep(PERIOD);
            }
        });

    if let Err(error) = spawned {
        log::error!("cannot start the plugin supervisor: {error}");
    }
}

fn supervise(hub: &PluginHub, instance: &Instance, warn: bool) {
    let Ok(mut helper) = instance.control.try_lock() else {
        return;
    };

    let pid = helper.pid() as i32;

    for notice in helper.notices() {
        apply(instance, pid, notice);
    }

    let running = helper.is_running();

    drop(helper);

    let offline = instance.mode == super::stream::Mode::Offline;

    if !running && offline && instance.health.alive.load(Ordering::Acquire) {
        if instance.offline_render {
            hub.render_modes
                .stopped_offline(&instance.plugin_id, &instance.file);
        } else {
            hub.render_modes.forget(&instance.plugin_id);
        }
    }

    if !running && instance.health.alive.swap(false, Ordering::AcqRel) {
        instance.health.crashed.store(true, Ordering::Release);
    }

    let counts = instance.mode == super::stream::Mode::Live;

    if counts && instance.crashed() && !instance.counted.swap(true, Ordering::AcqRel) {
        *hub.crashes
            .lock()
            .expect("crashes")
            .entry(instance.plugin_id.clone())
            .or_default() += 1;
    }

    report(instance, warn);
}

fn promote(pid: i32, tid: i32) {
    let spawned = std::thread::Builder::new()
        .name("plugin-realtime".into())
        .spawn(move || {
            if let Err(reason) = crate::realtime::promote_helper(pid, tid) {
                log::info!("a plugin's audio thread keeps normal priority: {reason}");
            }
        });

    if let Err(error) = spawned {
        log::warn!("cannot promote a plugin's audio thread: {error}");
    }
}

fn apply(instance: &Instance, pid: i32, notice: Notice) {
    match notice {
        Notice::AudioThread { tid } => promote(pid, tid),
        Notice::LatencyChanged { frames } | Notice::Restarted { latency: frames } => {
            instance.latency.store(frames, Ordering::Release)
        }
        Notice::Tail { frames } => instance.tail.store(frames, Ordering::Release),
        Notice::ParamChanged { id, value } => {
            instance.params.set(id, value);
            edited(instance, |edits| {
                edits.params.insert(id);
            });
        }
        Notice::ParamsRescanned { values, .. } => {
            for value in values {
                instance.params.set(value.id, value.value);
            }
        }
        Notice::StateDirty => {
            instance
                .diagnostics
                .lock()
                .expect("diagnostics")
                .state_dirty = true;
            edited(instance, |edits| edits.state = true);
        }
        Notice::GuiClosed => {
            if instance.editor_open.swap(false, Ordering::AcqRel) {
                if let Some(node) = instance.node() {
                    emit(PluginEvent::EditorClosed { node });
                }
            }
        }
        Notice::ParamCleared { id } => instance
            .diagnostics
            .lock()
            .expect("diagnostics")
            .log(format!("parameter {id} was removed by the plugin")),
        Notice::Log { severity, message } => instance
            .diagnostics
            .lock()
            .expect("diagnostics")
            .log(format!("{severity}: {message}")),
        Notice::Loading { loading } => instance.health.progress.store(loading, Ordering::Release),
    }
}

fn edited(instance: &Instance, record: impl FnOnce(&mut super::instance::EditLog)) {
    if !instance.editor_open.load(Ordering::Acquire) {
        return;
    }

    record(&mut instance.edits.lock().expect("edits"));

    if let Some(node) = instance.node() {
        emit(PluginEvent::Edited { node });
    }
}

fn report(instance: &Instance, warn: bool) {
    let mut diagnostics = instance.diagnostics.lock().expect("diagnostics");

    if instance.crashed() {
        if !diagnostics.crash_reported {
            diagnostics.crash_reported = true;
            diagnostics.warning = Some(instance.crash_message.clone());
            log::warn!("{} (instance {})", instance.crash_message, instance.id);
        }

        return;
    }

    if !warn {
        return;
    }

    let misses = instance.health.misses.load(Ordering::Relaxed);
    let new = misses.saturating_sub(diagnostics.last_misses);

    diagnostics.last_misses = misses;

    if new == 0 {
        return;
    }

    let warning = format!(
        "plugin {} missed {new} blocks in the last second",
        instance.plugin_id
    );

    log::warn!("{warning} (instance {})", instance.id);
    diagnostics.warning = Some(warning);
}
