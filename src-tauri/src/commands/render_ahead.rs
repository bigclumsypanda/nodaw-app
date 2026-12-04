use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

use crate::commands::stems_export::stem_factories;
use crate::plugin_host::bounced_tracks;
use crate::render_ahead::{bounce_at, BounceRequest, Bounced};
use crate::security::error::CommandError;

const MAX_KEYS: usize = 128 * (1 + crate::render_ahead::MAX_REGIONS);

static JOBS: Mutex<Option<HashMap<u64, Arc<AtomicBool>>>> = Mutex::new(None);

#[derive(Default)]
struct Leases {
    next: u64,
    held: HashMap<u64, Vec<String>>,
}

static LEASES: Mutex<Option<Leases>> = Mutex::new(None);

const MAX_LEASES: usize = 256;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BounceTrackRequest {
    pub job: u64,
    pub track: BounceRequest,
    #[serde(default)]
    pub urgent: bool,
    #[serde(default)]
    pub project: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BounceKeysRequest {
    pub keys: Vec<String>,
    #[serde(default)]
    pub project: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UsageRequest {
    #[serde(default)]
    pub project: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredBounce {
    pub key: String,
    pub bounced: Bounced,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelBounceRequest {
    pub job: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderAheadUsage {
    pub bytes: u64,
    pub project_bytes: Option<u64>,
}

fn project_id(project: Option<String>) -> Option<String> {
    project.filter(|id| {
        !id.is_empty()
            && id.len() <= 64
            && id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    })
}

fn usage(store: &crate::render_ahead::BounceStore, project: Option<&str>) -> RenderAheadUsage {
    RenderAheadUsage {
        bytes: store.usage(),
        project_bytes: project.map(|project| store.project_usage(project)),
    }
}

fn jobs<T>(work: impl FnOnce(&mut HashMap<u64, Arc<AtomicBool>>) -> T) -> T {
    let mut jobs = JOBS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);

    work(jobs.get_or_insert_with(HashMap::new))
}

#[tauri::command(rename = "render_ahead.bounce")]
pub async fn render_ahead_bounce(
    app: tauri::AppHandle,
    request: BounceTrackRequest,
) -> Result<Bounced, CommandError> {
    let factories = stem_factories(crate::commands::content::app_content_root(&app));
    let cancel = Arc::new(AtomicBool::new(false));
    let job = request.job;
    let project = project_id(request.project.clone());

    jobs(|jobs| jobs.insert(job, cancel.clone()));

    let prepared = tauri::async_runtime::spawn_blocking(move || {
        let store = bounced_tracks();
        let priority = if request.urgent {
            crate::background::Priority::User
        } else {
            crate::background::Priority::Low
        };
        let prepared = crate::background::run_cancellable(priority, &cancel, || {
            let prepared = crate::plugin_host::retrying(|| {
                bounce_at(&request.track, factories.clone(), &store, &cancel, priority)
            });

            if let (Some(project), Ok(_)) = (&project, &prepared) {
                let keys: Vec<String> = std::iter::once(request.track.key.clone())
                    .chain(
                        request
                            .track
                            .regions
                            .iter()
                            .map(|region| region.key.clone()),
                    )
                    .collect();

                store.tag(project, &keys);
            }

            store.prune_to_disk();

            prepared
        })
        .unwrap_or_else(|| Err("cancelled".into()));

        crate::memory::release_soon();

        prepared
    })
    .await;

    jobs(|jobs| jobs.remove(&job));

    prepared
        .map_err(|error| CommandError::service(format!("render-ahead worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[tauri::command(rename = "render_ahead.cancel")]
pub fn render_ahead_cancel(request: CancelBounceRequest) {
    if let Some(flag) = jobs(|jobs| jobs.get(&request.job).cloned()) {
        flag.store(true, Ordering::Release);
        crate::background::wake_waiting();
    }
}

#[tauri::command(rename = "render_ahead.usage")]
pub fn render_ahead_usage(request: Option<UsageRequest>) -> RenderAheadUsage {
    let project = project_id(request.unwrap_or_default().project);

    usage(&bounced_tracks(), project.as_deref())
}

fn keys(request: BounceKeysRequest) -> (Vec<String>, Option<String>) {
    let keys = request
        .keys
        .into_iter()
        .filter(|key| key.len() == 64 && key.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .take(MAX_KEYS)
        .collect();

    (keys, project_id(request.project))
}

#[tauri::command(rename = "render_ahead.lease")]
pub fn render_ahead_lease(request: BounceKeysRequest) -> Result<u64, CommandError> {
    let (keys, _) = keys(request);
    let mut leases = LEASES
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let leases = leases.get_or_insert_with(Leases::default);

    if leases.held.len() >= MAX_LEASES {
        return Err(CommandError::service("too many prepared-track leases"));
    }

    leases.next += 1;

    let id = leases.next;

    bounced_tracks().hold_keys(&keys);
    leases.held.insert(id, keys);

    Ok(id)
}

#[tauri::command(rename = "render_ahead.release")]
pub fn render_ahead_release(request: ReleaseRequest) {
    let keys = LEASES
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .as_mut()
        .and_then(|leases| leases.held.remove(&request.lease));

    if let Some(keys) = keys {
        bounced_tracks().release_keys(&keys);
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReleaseRequest {
    pub lease: u64,
}

#[tauri::command(rename = "render_ahead.pin")]
pub fn render_ahead_pin(request: BounceKeysRequest) -> RenderAheadUsage {
    let store = bounced_tracks();
    let (keys, project) = keys(request);

    if let Some(project) = &project {
        store.tag(project, &keys);
    }

    store.pin(keys);
    store.prune_to_disk();

    usage(&store, project.as_deref())
}

#[tauri::command(rename = "render_ahead.stored")]
pub fn render_ahead_stored(request: BounceKeysRequest) -> Vec<StoredBounce> {
    let store = bounced_tracks();
    let (keys, project) = keys(request);
    let stored = store.stored(&keys);

    if let Some(project) = &project {
        let found: Vec<String> = stored.iter().map(|(key, _, _)| key.clone()).collect();

        store.tag(project, &found);
    }

    stored
        .into_iter()
        .map(|(key, path, frames)| StoredBounce {
            key,
            bounced: Bounced {
                path,
                frames,
                rendered: 0,
                reused: 0,
                elapsed_ms: 0,
            },
        })
        .collect()
}

#[tauri::command(rename = "render_ahead.clear")]
pub fn render_ahead_clear(request: Option<UsageRequest>) -> RenderAheadUsage {
    let store = bounced_tracks();
    let project = project_id(request.unwrap_or_default().project);

    store.prune(0);

    usage(&store, project.as_deref())
}
