use std::sync::Mutex;

use base64::Engine as _;
use serde::Deserialize;
use tauri::{Emitter, State};

use crate::commands::content::{resolve_content_root, ContentProgress, CONTENT_PROGRESS_EVENT};
use crate::content::download::{self, ContentIndex, DownloadError, DownloadRegistry, PackDownload};
use crate::content::ContentPackSummary;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const BUNDLED_INDEX: &str = include_str!("../../resources/content-index.json");

const INDEX_URL_OVERRIDE: &str = "NODAW_CONTENT_INDEX_URL";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContentDownloadRequest {
    pub id: String,
    #[serde(default)]
    pub accepted_terms: bool,
}

fn content_root(guard: &State<'_, Mutex<PathGuard>>) -> Result<std::path::PathBuf, CommandError> {
    let guard = guard
        .lock()
        .map_err(|_| CommandError::service("path guard lock is poisoned"))?;

    resolve_content_root(&guard)
}

#[tauri::command(rename = "content.index")]
pub async fn content_index(
    registry: State<'_, DownloadRegistry>,
) -> Result<ContentIndex, CommandError> {
    let (source, index) = match std::env::var(INDEX_URL_OVERRIDE) {
        Ok(url) if download::validate_url(&url).is_ok() => {
            let client = download::http_client().map_err(CommandError::service)?;
            let index = download::fetch_index(&client, &url)
                .await
                .map_err(CommandError::service)?;

            (url, index)
        }
        _ => (
            "bundled".to_owned(),
            ContentIndex::parse(BUNDLED_INDEX).map_err(CommandError::service)?,
        ),
    };
    let index = index.for_runtimes(&nodaw_models::runtime::available);

    registry.remember_index(&source, index.clone());

    Ok(index)
}

#[tauri::command(rename = "content.download")]
pub async fn content_download(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    registry: State<'_, DownloadRegistry>,
    request: ContentDownloadRequest,
) -> Result<ContentPackSummary, CommandError> {
    let root = content_root(&guard)?;
    let pack = registry
        .indexed_pack(&request.id)
        .map_err(CommandError::service)?;

    if pack.acceptance.is_some() && !request.accepted_terms {
        return Err(CommandError::service(format!(
            "pack `{}` downloads only after its license terms are accepted",
            pack.id
        )));
    }

    let cancel = registry.start(&pack.id).map_err(CommandError::service)?;
    let client = download::http_client().map_err(CommandError::service)?;
    let id = pack.id.clone();
    let mut progress = |phase: &str, done: u64, total: u64| {
        let _ = app.emit(
            CONTENT_PROGRESS_EVENT,
            ContentProgress {
                id: id.clone(),
                phase: phase.into(),
                done,
                total,
            },
        );
    };
    let job = PackDownload {
        root: &root,
        pack: &pack,
        client: &client,
        cancel: &cancel,
    };
    let result = job.run(&mut progress).await;

    registry.finish(&pack.id);

    result.map_err(|error| match error {
        DownloadError::Cancelled => CommandError::service("download canceled"),
        DownloadError::Failed(message) => CommandError::service(message),
    })
}

#[tauri::command(rename = "content.model_kinds")]
pub fn content_model_kinds() -> Vec<&'static str> {
    nodaw_models::runtime::model_kinds()
}

#[tauri::command(rename = "content.free_space")]
pub fn content_free_space(guard: State<'_, Mutex<PathGuard>>) -> Option<u64> {
    let root = content_root(&guard).ok()?;
    let existing = root.ancestors().find(|folder| folder.is_dir())?;

    fs4::available_space(existing).ok()
}

#[tauri::command(rename = "content.cancel_download")]
pub fn content_cancel_download(
    registry: State<'_, DownloadRegistry>,
    request: ContentDownloadRequest,
) -> bool {
    registry.cancel(&request.id)
}

#[tauri::command(rename = "content.demo")]
pub async fn content_demo(
    registry: State<'_, DownloadRegistry>,
    request: ContentDownloadRequest,
) -> Result<String, CommandError> {
    let pack = registry
        .indexed_pack(&request.id)
        .map_err(CommandError::service)?;
    let demo = pack
        .demo
        .ok_or_else(|| CommandError::service(format!("pack `{}` has no demo", pack.id)))?;
    let client = download::http_client().map_err(CommandError::service)?;
    let bytes = download::fetch_verified(&client, &demo)
        .await
        .map_err(CommandError::service)?;

    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_bundled_index_parses_and_names_tagged_releases_or_pinned_commits_only() {
        let index = ContentIndex::parse(BUNDLED_INDEX).expect("bundled index");
        let tagged = |url: &str| url.contains("/releases/download/") && !url.contains("/latest/");
        let pinned = |url: &str| {
            url.split('/').any(|segment| {
                segment.len() == 40 && segment.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
        };

        for pack in &index.packs {
            for part in pack.parts.iter().chain(pack.demo.iter()) {
                assert!(
                    tagged(&part.url),
                    "{}: {} is not a tagged release",
                    pack.id,
                    part.url
                );
            }

            for url in pack.sources.values().flatten() {
                assert!(
                    tagged(url) || pinned(url),
                    "{}: {url} is neither tagged nor pinned",
                    pack.id
                );
            }
        }
    }
}
