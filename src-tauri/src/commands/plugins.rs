use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::Deserialize;

use nodaw_plugin_ipc::control::KeyswitchInfo;

use crate::plugin_host::{
    audibility, capture, capture_live, close_editor, default_folders, describe, describe_effect,
    emit_event, freeze_track, hub, keyswitches, live_keyswitches, open_editor, plugins, reports,
    snapshot_live, unblock, wrap, CaptureRequest, CapturedSound, EffectDescriptors, FrozenTrack,
    LiveCapture, LiveSnapshot, Mode, PluginEvent, Probe, ProbeResult, SettleSetting,
    SoundDescriptors, SoundSource,
};
use crate::security::error::CommandError;
use crate::security::folder_grants::FolderGrants;

static FREEZES: Mutex<Vec<(String, Arc<AtomicBool>)>> = Mutex::new(Vec::new());
static MEASURES: Mutex<Vec<(u64, Arc<AtomicBool>)>> = Mutex::new(Vec::new());

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FreezeTrackRequest {
    pub plan: RenderPlan,
    pub track_id: String,
    #[serde(default)]
    pub prepared: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelFreezeRequest {
    pub track_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReloadPluginRequest {
    pub plugin_id: String,
}

#[tauri::command(rename = "plugins.freeze_track")]
pub async fn plugins_freeze_track(
    app: tauri::AppHandle,
    request: FreezeTrackRequest,
) -> Result<FrozenTrack, CommandError> {
    let content_root = crate::commands::content::app_content_root(&app);
    let context = plugins();
    let factories = wrap(
        EngineFactories {
            instruments: Arc::new(DefaultInstrumentFactory::exporting(content_root)),
            effects: EngineFactories::default().effects,
        },
        &context,
        Mode::Offline,
    );
    let cancel = Arc::new(AtomicBool::new(false));

    FREEZES
        .lock()
        .expect("freezes")
        .push((request.track_id.clone(), cancel.clone()));

    let track = request.track_id.clone();
    let flag = cancel.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let bounced = crate::plugin_host::bounced_tracks();
        let prepared = request
            .prepared
            .as_deref()
            .and_then(|path| bounced.prepared_file(path));

        context.hub.render_modes.retrying(|| {
            freeze_track(
                &request.plan,
                &request.track_id,
                factories.clone(),
                &context.frozen,
                &flag,
                prepared.as_deref(),
            )
        })
    })
    .await;

    FREEZES
        .lock()
        .expect("freezes")
        .retain(|(id, running)| !(id == &track && Arc::ptr_eq(running, &cancel)));

    result
        .map_err(|error| CommandError::service(format!("freeze worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.cancel_freeze")]
pub fn plugins_cancel_freeze(request: CancelFreezeRequest) {
    for (track, cancel) in FREEZES.lock().expect("freezes").iter() {
        if track == &request.track_id {
            cancel.store(true, Ordering::Relaxed);
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RegisterStatesRequest {
    pub states: Vec<StateBlob>,
    #[serde(default)]
    pub replace: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateBlob {
    pub sha256: String,
    pub base64: String,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReports {
    pub reports: Vec<nodaw_plugin_ipc::control::ScanReport>,
}

// The scan runs plugin code, so it walks no folder the webview names; user folders are granted natively when picked.
const PLUGIN_GRANTS_FILE: &str = "plugin-folders.json";
const MAX_USER_FOLDERS: usize = 32;

fn plugin_grants(app: &tauri::AppHandle) -> Result<FolderGrants, CommandError> {
    use tauri::Manager;

    let data = app
        .path()
        .app_data_dir()
        .map_err(|error| CommandError::service(error.to_string()))?;

    Ok(FolderGrants::new(
        &data,
        PLUGIN_GRANTS_FILE,
        MAX_USER_FOLDERS,
    ))
}

fn scan_folders(
    managed: Option<std::path::PathBuf>,
    standard: Vec<std::path::PathBuf>,
    grants: &FolderGrants,
) -> Vec<std::path::PathBuf> {
    managed
        .into_iter()
        .chain(standard)
        .chain(grants.live())
        .collect()
}

fn app_cache(app: &tauri::AppHandle) -> Result<std::path::PathBuf, CommandError> {
    use tauri::Manager;

    app.path()
        .app_cache_dir()
        .map_err(|error| CommandError::service(error.to_string()))
}

#[tauri::command(rename = "plugins.scan_reports")]
pub async fn plugins_scan_reports(app: tauri::AppHandle) -> Result<ScanReports, CommandError> {
    let cache = app_cache(&app)?;
    let hub = plugins().hub;
    let Some(binary) = hub.binary().map(std::path::Path::to_path_buf) else {
        return Err(CommandError::service(hub.unavailable()));
    };
    let folders = scan_folders(
        super::plugin_install::managed_folder(&app).ok(),
        default_folders(),
        &plugin_grants(&app)?,
    );

    tauri::async_runtime::spawn_blocking(move || ScanReports {
        reports: reports(&binary, &cache, &folders, &|done, total| {
            emit_event(PluginEvent::ScanProgress { done, total });
        }),
    })
    .await
    .map_err(|error| CommandError::service(format!("plugin scan worker failed: {error}")))
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginLocation {
    pub path: String,
    pub exists: bool,
}

#[tauri::command(rename = "plugins.locations")]
pub fn plugins_locations(app: tauri::AppHandle) -> Vec<PluginLocation> {
    default_folders()
        .into_iter()
        .chain(super::plugin_install::managed_folder(&app).ok())
        .map(|folder| PluginLocation {
            exists: folder.is_dir(),
            path: folder.to_string_lossy().into_owned(),
        })
        .collect()
}

#[tauri::command(rename = "plugins.pick_folder")]
pub async fn plugins_pick_folder(app: tauri::AppHandle) -> Result<Option<String>, CommandError> {
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title("Add a plugin folder")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let granted = plugin_grants(&app)?.grant(folder.path())?;

    Ok(Some(granted.to_string_lossy().into_owned()))
}

#[tauri::command(rename = "plugins.folders")]
pub fn plugins_folders(app: tauri::AppHandle) -> Result<Vec<String>, CommandError> {
    Ok(plugin_grants(&app)?
        .load()
        .into_iter()
        .map(|folder| folder.to_string_lossy().into_owned())
        .collect())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PluginFolderRequest {
    pub path: String,
}

#[tauri::command(rename = "plugins.remove_folder")]
pub fn plugins_remove_folder(
    app: tauri::AppHandle,
    request: PluginFolderRequest,
) -> Result<(), CommandError> {
    plugin_grants(&app)?.revoke(std::path::Path::new(&request.path))
}

#[tauri::command(rename = "plugins.grant_assistant_folder")]
pub fn plugins_grant_assistant_folder(
    app: tauri::AppHandle,
    guard: tauri::State<'_, std::sync::Mutex<crate::security::path_guard::PathGuard>>,
    request: PluginFolderRequest,
) -> Result<String, CommandError> {
    let folder = guard
        .lock()
        .map_err(|_| CommandError::service("path guard lock is poisoned"))?
        .register_named(&request.path)?;

    if !folder.is_dir() {
        return Err(CommandError::service(format!(
            "{} is not a folder",
            folder.display()
        )));
    }

    let granted = plugin_grants(&app)?.grant(&folder)?;

    Ok(granted.to_string_lossy().into_owned())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RetryBlockedRequest {
    pub path: String,
}

#[tauri::command(rename = "plugins.retry_blocked")]
pub fn plugins_retry_blocked(
    app: tauri::AppHandle,
    request: RetryBlockedRequest,
) -> Result<(), CommandError> {
    unblock(&app_cache(&app)?, std::path::Path::new(&request.path)).map_err(CommandError::service)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AudibilityRequest {
    pub source: SoundSource,
    pub probes: Vec<Probe>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DescribeRequest {
    pub source: SoundSource,
    pub job: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelMeasureRequest {
    pub job: u64,
}

#[tauri::command(rename = "plugins.describe_sound")]
pub async fn plugins_describe_sound(
    request: DescribeRequest,
) -> Result<SoundDescriptors, CommandError> {
    measured(request.job, move |cancel| {
        describe(&plugins(), &request.source, cancel)
    })
    .await
}

#[tauri::command(rename = "plugins.describe_effect")]
pub async fn plugins_describe_effect(
    request: DescribeRequest,
) -> Result<EffectDescriptors, CommandError> {
    measured(request.job, move |cancel| {
        describe_effect(&plugins(), &request.source, cancel)
    })
    .await
}

async fn measured<T: Send + 'static>(
    job: u64,
    work: impl FnOnce(&AtomicBool) -> Result<T, String> + Send + 'static,
) -> Result<T, CommandError> {
    let cancel = Arc::new(AtomicBool::new(false));

    MEASURES
        .lock()
        .expect("measures")
        .push((job, cancel.clone()));

    let flag = cancel.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        crate::background::run(crate::background::Priority::Low, || work(&flag))
    })
    .await;

    MEASURES
        .lock()
        .expect("measures")
        .retain(|(_, running)| !Arc::ptr_eq(running, &cancel));

    result
        .map_err(|error| CommandError::service(format!("plugin measure worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.cancel_measure")]
pub fn plugins_cancel_measure(request: CancelMeasureRequest) {
    for (job, cancel) in MEASURES.lock().expect("measures").iter() {
        if *job == request.job {
            cancel.store(true, Ordering::Relaxed);
        }
    }
}

#[tauri::command(rename = "plugins.macro_audibility")]
pub async fn plugins_macro_audibility(
    request: AudibilityRequest,
) -> Result<Vec<ProbeResult>, CommandError> {
    if request.probes.len() > 16 {
        return Err(CommandError::service(
            "at most 16 parameters are checked at once",
        ));
    }

    tauri::async_runtime::spawn_blocking(move || {
        audibility(
            &plugins(),
            &request.source,
            &request.probes,
            &AtomicBool::new(false),
        )
    })
    .await
    .map_err(|error| CommandError::service(format!("plugin measure worker failed: {error}")))?
    .map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.register_states")]
pub fn plugins_register_states(request: RegisterStatesRequest) -> Result<(), CommandError> {
    use base64::Engine as _;

    let states = plugins().hub.states().clone();

    if request.replace {
        states.clear();
    }

    for blob in request.states {
        let max = crate::plugin_host::MAX_STATE_BYTES / 3 * 4 + 4;

        if blob.base64.len() > max {
            return Err(CommandError::service(format!(
                "plugin state {} is too large",
                blob.sha256
            )));
        }

        let bytes = base64::engine::general_purpose::STANDARD
            .decode(blob.base64.as_bytes())
            .map_err(|error| CommandError::service(error.to_string()))?;

        states
            .register(&blob.sha256, bytes)
            .map_err(CommandError::service)?;
    }

    Ok(())
}

#[tauri::command(rename = "plugins.capture_sound")]
pub async fn plugins_capture_sound(request: CaptureRequest) -> Result<CapturedSound, CommandError> {
    let hub = plugins().hub;

    tauri::async_runtime::spawn_blocking(move || capture(&hub, &request))
        .await
        .map_err(|error| CommandError::service(format!("plugin capture worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.reload")]
pub fn plugins_reload(request: ReloadPluginRequest) {
    hub().forgive(&request.plugin_id);
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditorRequest {
    pub node: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub closing: bool,
}

fn checked_node(node: &str) -> Result<&str, CommandError> {
    let owner =
        node.starts_with("track:") || node.starts_with("bus:") || node.starts_with("master/");
    let valid = node.len() <= 160 && owner && !node.chars().any(char::is_control);

    if valid {
        Ok(node)
    } else {
        Err(CommandError::service("not a plugin node"))
    }
}

#[tauri::command(rename = "plugins.open_editor")]
pub async fn plugins_open_editor(request: EditorRequest) -> Result<bool, CommandError> {
    checked_node(&request.node)?;
    tauri::async_runtime::spawn_blocking(move || open_editor(&hub(), &request.node, &request.title))
        .await
        .map_err(|error| CommandError::service(format!("plugin editor worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.close_editor")]
pub async fn plugins_close_editor(request: EditorRequest) -> Result<(), CommandError> {
    checked_node(&request.node)?;
    tauri::async_runtime::spawn_blocking(move || close_editor(&hub(), &request.node))
        .await
        .map_err(|error| CommandError::service(format!("plugin editor worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.capture_live")]
pub async fn plugins_capture_live(request: EditorRequest) -> Result<LiveCapture, CommandError> {
    checked_node(&request.node)?;
    tauri::async_runtime::spawn_blocking(move || {
        capture_live(&hub(), &request.node, request.closing)
    })
    .await
    .map_err(|error| CommandError::service(format!("plugin capture worker failed: {error}")))?
    .map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.snapshot_live")]
pub async fn plugins_snapshot_live(request: EditorRequest) -> Result<LiveSnapshot, CommandError> {
    checked_node(&request.node)?;
    tauri::async_runtime::spawn_blocking(move || snapshot_live(&hub(), &request.node))
        .await
        .map_err(|error| CommandError::service(format!("plugin capture worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SettleSettingsRequest {
    pub settings: std::collections::HashMap<String, SettleSetting>,
}

#[tauri::command(rename = "plugins.set_settle")]
pub fn plugins_set_settle(request: SettleSettingsRequest) -> Result<(), CommandError> {
    if request.settings.len() > 4_096 {
        return Err(CommandError::service("too many plugin settings"));
    }

    hub().set_settle(request.settings);

    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KeyswitchesRequest {
    pub sound: CaptureRequest,
    #[serde(default)]
    pub node: Option<String>,
}

#[tauri::command(rename = "plugins.keyswitches")]
pub async fn plugins_keyswitches(
    request: KeyswitchesRequest,
) -> Result<Vec<KeyswitchInfo>, CommandError> {
    let hub = plugins().hub;

    if let Some(node) = &request.node {
        checked_node(node)?;
    }

    tauri::async_runtime::spawn_blocking(move || {
        let live = request
            .node
            .as_deref()
            .and_then(|node| live_keyswitches(&hub, node, &request.sound.plugin_id))
            .and_then(Result::ok)
            .filter(|listed| !listed.is_empty());

        match live {
            Some(listed) => Ok(listed),
            None => keyswitches(&hub, &request.sound),
        }
    })
    .await
    .map_err(|error| CommandError::service(format!("plugin keyswitch worker failed: {error}")))?
    .map_err(CommandError::service)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scan_walks_only_standard_and_granted_folders() {
        let dir = std::env::temp_dir().join(format!("nodaw-plugin-folders-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let granted = dir.join("granted");
        let gone = dir.join("gone");

        std::fs::create_dir_all(&granted).unwrap();
        std::fs::create_dir_all(&gone).unwrap();

        let dir = dunce::canonicalize(&dir).unwrap();
        let (granted, gone) = (dir.join("granted"), dir.join("gone"));
        let grants = FolderGrants::new(&dir, PLUGIN_GRANTS_FILE, MAX_USER_FOLDERS);

        grants.grant(&granted).unwrap();
        grants.grant(&gone).unwrap();
        std::fs::remove_dir(&gone).unwrap();

        let folders = scan_folders(
            Some(dir.join("managed")),
            vec![dir.join("standard")],
            &grants,
        );

        assert_eq!(
            folders,
            vec![dir.join("managed"), dir.join("standard"), granted]
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}
