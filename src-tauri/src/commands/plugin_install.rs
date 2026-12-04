use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State};

use crate::content::download::{self, DownloadError, DownloadRegistry, Transfer};
use crate::plugin_install::catalog::{self, CatalogDownload, CatalogEntry};
use crate::plugin_install::install::{self, ArchivePart, ContentPart, InstallRecord};
use crate::plugin_install::unpack::ArchiveKind;
use crate::security::error::CommandError;

pub const PLUGIN_INSTALL_PROGRESS_EVENT: &str = "plugin-install://progress";

const FILE_INSTALL_KEY: &str = "plugin-file";

struct InstallClaim<'a> {
    registry: &'a DownloadRegistry,
    key: String,
    cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

impl<'a> InstallClaim<'a> {
    fn new(registry: &'a DownloadRegistry, key: &str) -> Result<Self, CommandError> {
        let cancel = registry
            .start(key)
            .map_err(|_| CommandError::service("this plugin is already being installed"))?;

        Ok(Self {
            registry,
            key: key.to_owned(),
            cancel,
        })
    }
}

impl Drop for InstallClaim<'_> {
    fn drop(&mut self) {
        self.registry.finish(&self.key);
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogView {
    #[serde(flatten)]
    pub entry: CatalogEntry,
    pub bytes: u64,
    pub installed: Option<String>,
    pub compatible: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallCatalog {
    pub entries: Vec<CatalogView>,
    pub files: Vec<InstallRecord>,
    pub folder: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub id: String,
    pub phase: String,
    pub done: u64,
    pub total: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InstallRequest {
    pub id: String,
    #[serde(default)]
    pub accepted_terms: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InstallIdRequest {
    pub id: String,
}

pub fn managed_folder(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    app.path()
        .app_data_dir()
        .map(|data| install::managed_root(&data))
        .map_err(|error| CommandError::service(error.to_string()))
}

#[tauri::command(rename = "plugins.install_catalog")]
pub fn plugins_install_catalog(app: tauri::AppHandle) -> Result<InstallCatalog, CommandError> {
    let root = managed_folder(&app)?;
    let installed = install::installed(&root);
    let glibc = install::glibc_version();
    let entries = catalog::entries()
        .into_iter()
        .map(|entry| CatalogView {
            bytes: entry.bytes(),
            installed: installed
                .iter()
                .find(|record| record.id == entry.id)
                .map(|record| record.version.clone()),
            compatible: compatible(entry.min_glibc.as_deref(), glibc),
            entry,
        })
        .collect();

    Ok(InstallCatalog {
        entries,
        files: installed
            .into_iter()
            .filter(|record| record.source == install::FILE_SOURCE)
            .collect(),
        folder: root.to_string_lossy().into_owned(),
    })
}

fn compatible(minimum: Option<&str>, glibc: Option<(u32, u32)>) -> bool {
    match (minimum.and_then(install::parse_version), glibc) {
        (Some(minimum), Some(system)) => system >= minimum,
        _ => true,
    }
}

#[tauri::command(rename = "plugins.install")]
pub async fn plugins_install(
    app: tauri::AppHandle,
    registry: State<'_, DownloadRegistry>,
    request: InstallRequest,
) -> Result<InstallRecord, CommandError> {
    let entry = catalog::entry(&request.id).ok_or_else(|| {
        CommandError::service(format!("`{}` is not in the plugin catalog", request.id))
    })?;

    if entry.terms.is_some() && !request.accepted_terms {
        return Err(CommandError::service(format!(
            "{} installs only after its license terms are accepted",
            entry.name
        )));
    }

    let root = managed_folder(&app)?;
    let downloads = app
        .path()
        .app_cache_dir()
        .map_err(|error| CommandError::service(error.to_string()))?
        .join("plugin-downloads");
    let key = format!("plugin:{}", entry.id);
    // Held until the install returns: a second request for the same plugin must not unpack into the same staging folders.
    let claim = InstallClaim::new(&registry, &key)?;
    let cancel = claim.cancel.clone();
    let client = download::http_client().map_err(CommandError::service)?;
    let transfer = Transfer {
        client: &client,
        cancel: &cancel,
    };
    let total = entry.bytes();
    let id = entry.id.clone();
    let emit = |phase: &str, done: u64| {
        let _ = app.emit(
            PLUGIN_INSTALL_PROGRESS_EVENT,
            InstallProgress {
                id: id.clone(),
                phase: phase.into(),
                done,
                total,
            },
        );
    };
    let plugin_file = downloads.join(format!(
        "{}-{}.{}",
        entry.id, entry.version, entry.download.archive
    ));
    let content_file = entry.content.as_ref().map(|content| {
        downloads.join(format!(
            "{}-{}-data.{}",
            entry.id, entry.version, content.download.archive
        ))
    });
    let fetched = async {
        fetch(&transfer, &entry.download, &plugin_file, 0, &emit).await?;

        if let (Some(content), Some(file)) = (&entry.content, &content_file) {
            fetch(
                &transfer,
                &content.download,
                file,
                entry.download.bytes,
                &emit,
            )
            .await?;
        }

        Ok::<(), DownloadError>(())
    }
    .await;

    fetched.map_err(|error| match error {
        DownloadError::Cancelled => CommandError::service("install canceled"),
        DownloadError::Failed(message) => CommandError::service(message),
    })?;
    emit("unpack", total);

    let record = InstallRecord {
        id: entry.id.clone(),
        name: entry.name.clone(),
        version: entry.version.clone(),
        files: Vec::new(),
        source: "catalog".into(),
    };
    let installed = tauri::async_runtime::spawn_blocking(move || {
        let plugin = archive_part(&plugin_file, &entry.download, &entry.files)?;
        let wanted: Vec<String> = entry
            .content
            .iter()
            .map(|content| content.from.clone())
            .collect();
        let content = match (&entry.content, &content_file) {
            (Some(content), Some(file)) => Some(ContentPart {
                archive: archive_part(file, &content.download, &wanted)?,
                to: &content.to,
            }),
            _ => None,
        };
        let installed = install::install(&root, record, &plugin, content.as_ref());

        let _ = std::fs::remove_file(&plugin_file);
        content_file
            .iter()
            .for_each(|file| drop(std::fs::remove_file(file)));

        installed
    })
    .await
    .map_err(|error| CommandError::service(format!("plugin install worker failed: {error}")))?
    .map_err(CommandError::service)?;

    emit("done", total);

    Ok(installed)
}

fn archive_part<'a>(
    path: &'a Path,
    download: &CatalogDownload,
    wanted: &'a [String],
) -> Result<ArchivePart<'a>, String> {
    let kind = ArchiveKind::parse(&download.archive)
        .ok_or_else(|| format!("unknown archive format `{}`", download.archive))?;

    Ok(ArchivePart { path, kind, wanted })
}

async fn fetch(
    transfer: &Transfer<'_>,
    download: &CatalogDownload,
    target: &Path,
    before: u64,
    emit: &(dyn Fn(&str, u64) + Sync),
) -> Result<(), DownloadError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| DownloadError::Failed(error.to_string()))?;
    }

    transfer
        .fetch(&download.file(), target, &mut |done| {
            emit("download", before + done)
        })
        .await
}

#[tauri::command(rename = "plugins.cancel_install")]
pub fn plugins_cancel_install(registry: State<'_, DownloadRegistry>, request: InstallIdRequest) {
    registry.cancel(&format!("plugin:{}", request.id));
}

#[tauri::command(rename = "plugins.uninstall")]
pub fn plugins_uninstall(
    app: tauri::AppHandle,
    request: InstallIdRequest,
) -> Result<(), CommandError> {
    install::uninstall(&managed_folder(&app)?, &request.id).map_err(CommandError::service)
}

#[tauri::command(rename = "plugins.install_file")]
pub async fn plugins_install_file(
    app: tauri::AppHandle,
    registry: State<'_, DownloadRegistry>,
) -> Result<Option<InstallRecord>, CommandError> {
    let Some(picked) = rfd::AsyncFileDialog::new()
        .set_title("Add a downloaded plugin")
        .add_filter(
            "Plugin archives",
            &["zip", "gz", "tgz", "xz", "txz", "7z", "deb"],
        )
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    let path = picked.path().to_path_buf();
    let kind = ArchiveKind::of_file(&path).ok_or_else(|| {
        CommandError::service("NoDAW reads zip, tar.gz, tar.xz, 7z and deb files")
    })?;
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let root = managed_folder(&app)?;
    let record = InstallRecord {
        id: format!("file-{}", install::slug(&name)),
        name,
        version: String::new(),
        files: Vec::new(),
        source: install::FILE_SOURCE.into(),
    };
    let _claim = InstallClaim::new(&registry, FILE_INSTALL_KEY)?;

    tauri::async_runtime::spawn_blocking(move || {
        install::install(
            &root,
            record,
            &ArchivePart {
                path: &path,
                kind,
                wanted: &[],
            },
            None,
        )
    })
    .await
    .map_err(|error| CommandError::service(format!("plugin install worker failed: {error}")))?
    .map(Some)
    .map_err(CommandError::service)
}
