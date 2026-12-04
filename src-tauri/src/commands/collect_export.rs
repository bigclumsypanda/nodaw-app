use std::path::Path;
use std::sync::Mutex;

use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::export::safe_credits;
use crate::commands::stems_export::{render_stems_into, stem_factories};
use crate::content::manifest::ALLOWED_LICENSES;
use crate::content::store::ContentPackSummary;
use crate::filesystem::atomic_write;
use crate::persistence::project_store::embed_frozen_stems;
use crate::security::error::CommandError;
use crate::security::path_guard::{PathGuard, ScopeKind};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CollectProjectRequest {
    pub project_path: String,
    pub songs: Vec<CollectSong>,
    #[serde(default)]
    pub dirty: bool,
    #[serde(default)]
    pub credits: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CollectSong {
    pub id: String,
    pub plan: RenderPlan,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectedPack {
    pub id: String,
    pub version: String,
    pub hash: Option<String>,
    pub license: Option<String>,
    pub included: bool,
    pub bytes: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectProjectResult {
    pub directory: String,
    pub project_file: String,
    pub lock_path: String,
    pub report_path: String,
    pub packs: Vec<CollectedPack>,
    pub frozen_stems: Option<String>,
    pub warnings: Vec<String>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

fn copy_tree(source: &Path, target: &Path) -> Result<u64, String> {
    std::fs::create_dir_all(target)
        .map_err(|error| format!("cannot create {}: {error}", target.display()))?;

    let mut bytes = 0u64;

    for entry in std::fs::read_dir(source)
        .map_err(|error| format!("cannot read {}: {error}", source.display()))?
    {
        let entry = entry.map_err(|error| format!("cannot read {}: {error}", source.display()))?;
        let file_type = entry
            .file_type()
            .map_err(|error| format!("cannot stat {}: {error}", entry.path().display()))?;
        let destination = target.join(entry.file_name());

        if file_type.is_dir() {
            bytes += copy_tree(&entry.path(), &destination)?;
        } else if file_type.is_file() {
            bytes += std::fs::copy(entry.path(), &destination)
                .map_err(|error| format!("cannot copy {}: {error}", entry.path().display()))?;
        }
    }

    Ok(bytes)
}

fn unfrozen_plugin_tracks(song: &CollectSong, project: &[u8]) -> Vec<String> {
    let frozen: Vec<String> = crate::format::project::open::open_project(project)
        .ok()
        .and_then(|document| {
            document
                .manifest
                .songs
                .into_iter()
                .find(|meta| meta.id == song.id)
        })
        .map(|meta| meta.frozen.into_iter().map(|stem| stem.track).collect())
        .unwrap_or_default();

    song.plan
        .tracks
        .iter()
        .filter(|track| track.instrument.kind == nodaw_dsp::plugin::CLAP && !frozen.contains(&track.id))
        .map(|track| format!("song `{}`: track `{}` plays a plugin and has no frozen stem; without the plugin it plays the role default", song.id, track.id))
        .collect()
}

fn song_dependencies(songs: &[CollectSong]) -> Vec<&nodaw_dsp::plan::DependencyRef> {
    let mut seen = std::collections::HashSet::new();

    songs
        .iter()
        .flat_map(|song| song.plan.dependencies.iter())
        .filter(|dependency| seen.insert(dependency.id.as_str()))
        .collect()
}

fn pack_is_redistributable(pack: &ContentPackSummary) -> bool {
    pack.license
        .as_ref()
        .is_some_and(|license| ALLOWED_LICENSES.contains(&license.id.as_str()))
}

pub fn authorize_project(
    guard: &PathGuard,
    project_path: &str,
) -> Result<std::path::PathBuf, CommandError> {
    guard.authorize(
        project_path,
        "export.collect",
        &[ScopeKind::UserSelectedFile],
    )
}

pub fn collect_project(
    project_path: &Path,
    songs: &[CollectSong],
    packs: &[ContentPackSummary],
    directory: &Path,
    factories: EngineFactories,
    dirty: bool,
    credits: Option<&str>,
) -> Result<CollectProjectResult, String> {
    if dirty {
        return Err(
            "save the project first — the collected copy would not match the current score".into(),
        );
    }

    if !project_path.is_file() {
        return Err("save the project first — Collect needs the .nodaw file".into());
    }

    // Song ids name the frozen-stem folders: accept only a project's own ids (`s1`, …).
    if let Some(song) = songs
        .iter()
        .find(|song| !crate::format::project::ids::is_song_id(&song.id))
    {
        return Err(format!("`{}` is not a song id", song.id));
    }

    std::fs::create_dir_all(directory)
        .map_err(|error| format!("cannot create {}: {error}", directory.display()))?;

    let file_name = project_path
        .file_name()
        .ok_or_else(|| "the project path has no file name".to_string())?;
    let project_target = directory.join(file_name);

    let original =
        std::fs::read(project_path).map_err(|error| format!("cannot read the project: {error}"))?;
    let (collected_project, unavailable) =
        embed_frozen_stems(&original, crate::plugin_host::plugins().frozen.as_ref())?;

    atomic_write(&project_target, &collected_project)
        .map_err(|error| format!("cannot copy the project: {error}"))?;

    let dependencies = song_dependencies(songs);
    let mut collected = Vec::with_capacity(dependencies.len());
    let mut frozen_packs: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = unavailable
        .iter()
        .map(|hash| format!("frozen stem {hash} is not in this computer's cache; freeze the track again to include it"))
        .collect();

    for song in songs {
        warnings.extend(unfrozen_plugin_tracks(song, &original));
    }

    for dependency in dependencies {
        let pack = packs.iter().find(|pack| pack.id == dependency.id);
        let included = pack.is_some_and(pack_is_redistributable);
        let mut bytes = None;

        if let Some(pack) = pack.filter(|_| included) {
            let target = directory.join("content").join(&pack.id);
            let copied = copy_tree(Path::new(&pack.path), &target)?;

            bytes = Some(copied);
        }

        if !included {
            frozen_packs.push(dependency.id.clone());

            if pack.is_none() {
                warnings.push(format!(
                    "content pack `{}` is not installed; frozen stems cover its material",
                    dependency.id
                ));
            }
        }

        collected.push(CollectedPack {
            id: dependency.id.clone(),
            version: dependency.version.clone(),
            hash: dependency.hash.clone(),
            license: pack
                .and_then(|pack| pack.license.as_ref())
                .map(|license| license.id.clone()),
            included,
            bytes,
        });
    }

    let mut frozen_stems = None;

    if !frozen_packs.is_empty() {
        let frozen_dir = directory.join("frozen-stems");
        let mut files = 0;

        for song in songs.iter().filter(|song| {
            song.plan
                .dependencies
                .iter()
                .any(|dependency| frozen_packs.contains(&dependency.id))
        }) {
            let song_dir = frozen_dir.join(&song.id);

            std::fs::create_dir_all(&song_dir)
                .map_err(|error| format!("cannot create {}: {error}", song_dir.display()))?;

            files += render_stems_into(&song.plan, factories.clone(), &song_dir, None, credits)?
                .files
                .len();
        }

        frozen_stems = Some(frozen_dir.to_string_lossy().into_owned());
        warnings.push(format!(
            "packs not redistributable: {}; {files} frozen stem file(s) written to frozen-stems/<song>/",
            frozen_packs.join(", "),
        ));
    }

    let lock = serde_json::json!({
        "format": { "id": "nodaw/collect-lock", "version": 1 },
        "project": file_name.to_string_lossy(),
        "dependencies": collected,
    });
    let lock_path = directory.join("dependency-lock.json");

    atomic_write(
        &lock_path,
        format!(
            "{}\n",
            serde_json::to_string_pretty(&lock).map_err(|error| error.to_string())?
        )
        .as_bytes(),
    )
    .map_err(|error| format!("cannot write the dependency lock: {error}"))?;

    let report_path = directory.join("collect-report.md");
    let mut report = String::from("# Collect report\n\n");

    report.push_str(&format!("- Project: `{}`\n", file_name.to_string_lossy()));

    for pack in &collected {
        if pack.included {
            report.push_str(&format!(
                "- Pack `{}` v{} included ({}), {} bytes\n",
                pack.id,
                pack.version,
                pack.license.as_deref().unwrap_or("license unknown"),
                pack.bytes.unwrap_or(0)
            ));
        } else {
            report.push_str(&format!(
                "- Pack `{}` v{} cannot be redistributed ({}); frozen pre-master stems of the songs that use it ship alongside (per-track freezing is not implemented yet)\n",
                pack.id,
                pack.version,
                pack.license.as_deref().unwrap_or("license unknown")
            ));
        }
    }

    if frozen_stems.is_some() {
        report.push_str(
            "- Frozen stems: `frozen-stems/<song>/` (pre-master, aligned from bar 1 with tails)\n",
        );
    }

    report.push_str("- Dependency lock: `dependency-lock.json`\n");
    report.push_str(
        "\nOffline use: install the packs from `content/` (Settings → Content), then open the project file.\n",
    );
    atomic_write(&report_path, report.as_bytes())
        .map_err(|error| format!("cannot write the collect report: {error}"))?;

    Ok(CollectProjectResult {
        directory: directory.to_string_lossy().into_owned(),
        project_file: project_target.to_string_lossy().into_owned(),
        lock_path: lock_path.to_string_lossy().into_owned(),
        report_path: report_path.to_string_lossy().into_owned(),
        packs: collected,
        frozen_stems,
        warnings,
    })
}

#[tauri::command(rename = "export.collect")]
pub async fn collect_project_command(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: CollectProjectRequest,
) -> Result<Option<CollectProjectResult>, CommandError> {
    let project_path =
        authorize_project(&*guard.lock().map_err(lock_error)?, &request.project_path)?;
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose a folder for the collected project")
        .pick_folder()
        .await;
    let Some(folder) = picked else {
        return Ok(None);
    };
    let (directory, factories, packs) = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let directory = guard.register_user_selected_directory(folder.path().to_path_buf())?;
        let content_root = crate::commands::content::resolve_content_root(&guard).ok();
        let packs = match content_root.as_deref() {
            Some(root) => crate::content::ContentStore::new(root.to_path_buf())
                .list()
                .unwrap_or_default(),
            None => Vec::new(),
        };

        (directory, stem_factories(content_root), packs)
    };
    let credits = safe_credits(request.credits.clone());
    let dirty = request.dirty;
    let result = tauri::async_runtime::spawn_blocking(move || {
        crate::commands::export_progress::reporting(&app, || {
            collect_project(
                &project_path,
                &request.songs,
                &packs,
                &directory,
                factories,
                dirty,
                credits.as_deref(),
            )
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("collect worker failed: {error}")))?
    .map_err(CommandError::service)?;

    Ok(Some(result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::content::manifest::PackLicense;
    use std::path::PathBuf;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nodaw-collect-{tag}-{}", std::process::id()));

        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("collect dir");

        dir
    }

    fn project_file(directory: &Path) -> PathBuf {
        let path = directory.join("song.nodaw");

        let manifest = r#"{"format":{"id":"nodaw/project","version":3},"project":{"id":"p1","name":"Album","createdAt":"t","updatedAt":"t"},"songs":[{"id":"s1","name":"Intro","createdAt":"t","updatedAt":"t"},{"id":"s2","name":"Battle","createdAt":"t","updatedAt":"t"}]}"#;
        let songs = ["s1", "s2"].map(|id| crate::format::container::SongEntry {
            id: id.into(),
            score: "song tempo=120".into(),
        });

        std::fs::write(
            &path,
            crate::format::project::write::write_project(manifest, &songs).expect("container"),
        )
        .expect("project");

        path
    }

    fn pack_summary(root: &Path, id: &str, license: &str) -> ContentPackSummary {
        let pack_dir = root.join(id);

        std::fs::create_dir_all(&pack_dir).expect("pack dir");
        std::fs::write(pack_dir.join("sample.wav"), b"RIFF0000WAVE").expect("sample");

        ContentPackSummary {
            id: id.into(),
            name: id.into(),
            version: "1.0.0".into(),
            revision: None,
            hash: "hash".into(),
            license: Some(PackLicense {
                id: license.into(),
                author: "Tester".into(),
                source: "https://example.com".into(),
            }),
            instruments: Vec::new(),
            models: Vec::new(),
            gear: Vec::new(),
            file_count: 1,
            bytes_total: 12,
            path: pack_dir.to_string_lossy().into_owned(),
            error: None,
            warnings: Vec::new(),
            origin: None,
            library: None,
        }
    }

    fn plan_with_dependencies(ids: &[&str]) -> RenderPlan {
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.dependencies = ids
            .iter()
            .map(|id| nodaw_dsp::plan::DependencyRef {
                id: (*id).into(),
                version: "1.0.0".into(),
                hash: Some("hash".into()),
            })
            .collect();

        plan
    }

    fn song(id: &str, packs: &[&str]) -> CollectSong {
        CollectSong {
            id: id.into(),
            plan: plan_with_dependencies(packs),
        }
    }

    #[test]
    fn collects_the_project_redistributable_packs_of_every_song_and_the_lock() {
        let root = temp_dir("root");
        let out = temp_dir("out");
        let project = project_file(&root);
        let packs = [
            pack_summary(&root, "pack-a", "CC0-1.0"),
            pack_summary(&root, "pack-b", "CC0-1.0"),
        ];
        let result = collect_project(
            &project,
            &[song("s1", &["pack-a"]), song("s2", &["pack-a", "pack-b"])],
            &packs,
            &out,
            EngineFactories::default(),
            false,
            None,
        )
        .expect("collect");

        assert!(Path::new(&result.project_file).exists());
        assert!(out.join("content/pack-a/sample.wav").exists());
        assert!(out.join("content/pack-b/sample.wav").exists());
        assert!(out.join("dependency-lock.json").exists());
        assert!(out.join("collect-report.md").exists());
        assert!(result.frozen_stems.is_none());
        assert_eq!(result.packs.len(), 2);
        assert!(result.packs[0].included);
        assert!(result.packs[0].bytes.unwrap_or(0) > 0);

        let lock: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&result.lock_path).expect("lock"))
                .expect("lock json");

        assert_eq!(lock["dependencies"][0]["id"], "pack-a");
        assert_eq!(lock["dependencies"][0]["included"], true);

        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&out);
    }

    #[test]
    fn freezes_stems_for_a_pack_that_cannot_be_redistributed() {
        let root = temp_dir("frozen-root");
        let out = temp_dir("frozen-out");
        let project = project_file(&root);
        let pack = pack_summary(&root, "pack-nc", "CC-BY-NC-4.0");
        let result = collect_project(
            &project,
            &[song("s1", &[]), song("s2", &["pack-nc"])],
            &[pack],
            &out,
            EngineFactories::default(),
            false,
            None,
        )
        .expect("collect");

        assert!(!out.join("content/pack-nc").exists());
        assert!(result.frozen_stems.is_some());
        assert!(
            out.join("frozen-stems/s2").exists(),
            "the song that uses the pack"
        );
        assert!(!out.join("frozen-stems/s1").exists(), "a song without it");
        assert!(!result.packs[0].included);

        let report = std::fs::read_to_string(&result.report_path).expect("report");

        assert!(report.contains("cannot be redistributed"), "{report}");
        assert!(
            result
                .warnings
                .iter()
                .any(|warning| warning.contains("not redistributable")),
            "{:?}",
            result.warnings
        );

        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&out);
    }

    #[test]
    fn refuses_to_collect_an_unsaved_project() {
        let out = temp_dir("unsaved");
        let error = collect_project(
            Path::new("/does/not/exist.nodaw"),
            &[song("s1", &[])],
            &[],
            &out,
            EngineFactories::default(),
            false,
            None,
        )
        .expect_err("unsaved project");

        assert!(error.contains("save the project first"), "{error}");

        let _ = std::fs::remove_dir_all(&out);
    }

    #[test]
    fn reads_only_a_project_the_user_opened_and_names_folders_by_song_ids() {
        let dir = temp_dir("authorize");
        let project = project_file(&dir);
        let mut guard = PathGuard::default();

        assert!(
            authorize_project(&guard, &project.to_string_lossy()).is_err(),
            "a path the webview names is not readable by itself"
        );

        guard
            .register_user_selected_file(project.clone())
            .expect("picked");

        assert!(authorize_project(&guard, &project.to_string_lossy()).is_ok());

        for id in ["../escape", "/tmp/elsewhere", "S1 x"] {
            let error = collect_project(
                &project,
                &[song(id, &[])],
                &[],
                &dir.join("out"),
                EngineFactories::default(),
                false,
                None,
            )
            .expect_err("not a song id");

            assert!(error.contains("is not a song id"), "{error}");
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn refuses_to_collect_a_dirty_project() {
        let root = temp_dir("dirty");
        let out = temp_dir("dirty-out");
        let project = project_file(&root);
        let error = collect_project(
            &project,
            &[song("s1", &[])],
            &[],
            &out,
            EngineFactories::default(),
            true,
            None,
        )
        .expect_err("dirty project");

        assert!(error.contains("save the project first"), "{error}");

        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&out);
    }

    #[test]
    fn collected_packs_install_into_a_fresh_store_and_render_identically() {
        use nodaw_dsp::export::capture_stems;
        use nodaw_dsp::offline::OfflineRenderOptions;
        use std::sync::atomic::AtomicBool;

        let source = temp_dir("install-source");
        let out = temp_dir("install-out");
        let fresh = temp_dir("install-fresh");
        let project = project_file(&source);
        let hash = crate::commands::export::test_support::pack_fixture(&source);
        let packs = crate::content::ContentStore::new(source.clone())
            .list()
            .expect("list");
        let mut plan = plan_with_dependencies(&["pack-a"]);

        plan.dependencies[0].hash = Some(hash.clone());
        let songs = [CollectSong {
            id: "s1".into(),
            plan: plan.clone(),
        }];
        let result = collect_project(
            &project,
            &songs,
            &packs,
            &out,
            EngineFactories::default(),
            false,
            None,
        )
        .expect("collect");

        let installed = crate::content::ContentStore::new(fresh.clone())
            .install(&out.join("content/pack-a"))
            .expect("install");

        assert_eq!(installed.id, "pack-a");
        assert_eq!(installed.hash, hash);

        let lock: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&result.lock_path).expect("lock"))
                .expect("lock json");

        assert_eq!(lock["dependencies"][0]["hash"], hash);
        assert_eq!(plan.dependencies[0].hash.as_deref(), Some(hash.as_str()));

        let cancel = AtomicBool::new(false);
        let source_capture = capture_stems(
            &plan,
            OfflineRenderOptions::default(),
            stem_factories(Some(source.clone())),
            &cancel,
        )
        .expect("source render");
        let fresh_capture = capture_stems(
            &plan,
            OfflineRenderOptions::default(),
            stem_factories(Some(fresh.clone())),
            &cancel,
        )
        .expect("fresh render");

        assert_eq!(source_capture.frames, fresh_capture.frames);
        assert_eq!(
            nodaw_dsp::testing::checksum(&source_capture.master_input),
            nodaw_dsp::testing::checksum(&fresh_capture.master_input)
        );

        let _ = std::fs::remove_dir_all(&source);
        let _ = std::fs::remove_dir_all(&out);
        let _ = std::fs::remove_dir_all(&fresh);
    }
}
