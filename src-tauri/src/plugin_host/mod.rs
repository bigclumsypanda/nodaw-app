mod activity;
mod bridge;
mod capture;
mod catalog;
mod editors;
mod effect_measure;
mod events;
mod factory;
mod freeze;
mod frozen;
mod hub;
mod instance;
mod measure;
mod memory_gate;
mod notes;
mod proxy;
pub(crate) mod render_modes;
mod settle;
mod settle_policy;
mod sfizz_sounds;
mod spawner;
mod states;
mod stream;
mod supervisor;
mod tempo;
mod warm;

#[cfg(test)]
mod tests;

pub use activity::{app_cpu_time, tree_memory};
pub use capture::{capture, keyswitches, CaptureRequest, CapturedSound};
pub use catalog::{default_folders, reports, unblock};
pub use editors::{
    capture_live, close_editor, editor_open, live_keyswitches, open_editor, snapshot_live,
    LiveCapture, LiveSnapshot,
};
pub use effect_measure::{describe_effect, EffectDescriptors};
pub use events::{emit as emit_event, set_sink as set_event_sink, PluginEvent};
#[cfg(test)]
pub use factory::Plugins;
pub use factory::{bounced_tracks, init_frozen_store, plugins, take_clips, wrap};
pub use freeze::{freeze_track, FrozenTrack};
pub use frozen::{FrozenStore, StemWriter, MAX_STEM_FRAMES};
pub use hub::{hub, PluginTelemetry};
pub use measure::{audibility, describe, Probe, ProbeResult, SoundDescriptors, SoundSource};
pub use settle::SettleSetting;
pub use sfizz_sounds::{sounds as sfizz_sounds, SfizzSounds};
pub use states::MAX_STATE_BYTES;
pub use stream::{note_callback_frames, Mode};

use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::plugin::{CLAP, CLAP_FX};

pub fn retrying<T, E>(render: impl FnMut() -> Result<T, E>) -> Result<T, E> {
    hub().render_modes.retrying(render)
}

pub fn plugin_tracks(plan: &RenderPlan) -> Vec<String> {
    plan.tracks
        .iter()
        .filter(|track| {
            track.instrument.kind == CLAP
                || track.inserts.iter().any(|insert| insert.kind == CLAP_FX)
        })
        .map(|track| track.id.clone())
        .collect()
}
