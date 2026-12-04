use crate::format::error::OpenError;
use serde::{Deserialize, Serialize};

// Released format versions are append-only: every older version keeps a migration step to the next one.
pub const PROJECT_FORMAT_VERSION: u32 = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectManifest {
    pub format: FormatIdentity,
    pub project: ProjectIdentity,
    pub songs: Vec<SongMeta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dependencies: Vec<DependencyLock>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pinned: Vec<PinnedRenderMeta>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub plugins: Vec<PluginLock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<ProjectSettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_configuration: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<WorkspaceFileMeta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkspaceFileMeta {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub media_type: String,
    pub size: u64,
    pub sha256: String,
    pub added_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub analysis: Option<FileAnalysis>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileAnalysis {
    pub version: u32,
}

impl WorkspaceFileMeta {
    pub fn entry(&self) -> Option<String> {
        crate::format::workspace_files::type_for_media(&self.media_type)
            .map(|file_type| format!("{}.{}", self.sha256, file_type.extension))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FormatIdentity {
    pub id: String,
    pub version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectIdentity {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SongMeta {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub frozen: Vec<FrozenStemMeta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DependencyLock {
    pub id: String,
    pub version: String,
    pub hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PinnedRenderMeta {
    pub entry: String,
    pub scope: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section: Option<String>,
    pub revision: u64,
    pub gen: u64,
    pub engine: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PluginLock {
    pub id: String,
    pub version: String,
    pub vendor: String,
    pub name: String,
    pub format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FrozenStemMeta {
    pub track: String,
    pub hash: String,
    pub fingerprint: String,
    pub frames: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectSettings {
    pub portable: String,
}

pub fn parse_manifest_value(value: serde_json::Value) -> Result<ProjectManifest, OpenError> {
    check_format(&value)?;

    let manifest: ProjectManifest = serde_json::from_value(value)
        .map_err(|e| OpenError::schema_issue("manifest", e.to_string()))?;

    if !super::ids::is_safe_id(&manifest.project.id)
        || manifest.project.name.trim().is_empty()
        || manifest.project.name.len() > 512
    {
        return Err(OpenError::schema_issue(
            "project",
            "invalid identity or name",
        ));
    }
    if manifest.project.created_at.len() > 128 || manifest.project.updated_at.len() > 128 {
        return Err(OpenError::schema_issue("project", "invalid timestamp"));
    }
    if let Some(engine) = &manifest.engine {
        if engine.is_empty() || engine.len() > 64 {
            return Err(OpenError::schema_issue("engine", "invalid engine version"));
        }
    }
    validate_songs(&manifest.songs)?;
    validate_dependencies(&manifest.dependencies)?;
    validate_pinned(&manifest.pinned)?;
    validate_plugins(&manifest)?;
    validate_files(&manifest.files)?;
    super::metadata::validate(manifest.metadata.as_ref(), &manifest.songs, &manifest.files)?;
    if let Some(config) = &manifest.agent_configuration {
        super::agent_configuration::validate(config)?;
    }
    Ok(manifest)
}

fn check_format(value: &serde_json::Value) -> Result<(), OpenError> {
    let format = value.get("format");
    let id = format
        .and_then(|format| format.get("id"))
        .and_then(serde_json::Value::as_str);
    let version = format
        .and_then(|format| format.get("version"))
        .and_then(serde_json::Value::as_u64);

    if id != Some("nodaw/project") {
        return Err(OpenError::schema_issue(
            "format",
            "unsupported NoDAW project format",
        ));
    }

    if version != Some(u64::from(PROJECT_FORMAT_VERSION)) {
        return Err(OpenError::schema_issue(
            "format",
            format!(
                "project format version {} is not supported; this build reads version {PROJECT_FORMAT_VERSION}",
                version.map_or_else(|| "?".to_string(), |version| version.to_string())
            ),
        ));
    }

    Ok(())
}

fn validate_songs(songs: &[SongMeta]) -> Result<(), OpenError> {
    if songs.is_empty() || songs.len() > crate::format::MAX_SONGS {
        return Err(OpenError::schema_issue(
            "songs",
            format!("a project holds 1 to {} songs", crate::format::MAX_SONGS),
        ));
    }

    let mut ids = std::collections::HashSet::new();

    for song in songs {
        let valid = super::ids::is_song_id(&song.id)
            && ids.insert(song.id.as_str())
            && is_bounded_text(&song.name, 512)
            && song.name.chars().count() <= 128
            && !song.name.trim().is_empty()
            && song.created_at.len() <= 128
            && song.updated_at.len() <= 128;

        if !valid {
            return Err(OpenError::schema_issue(
                "songs",
                "invalid or duplicate song entry",
            ));
        }
    }

    Ok(())
}

fn validate_dependencies(dependencies: &[DependencyLock]) -> Result<(), OpenError> {
    if dependencies.len() > 512 {
        return Err(OpenError::schema_issue(
            "dependencies",
            "more than 512 locked dependencies",
        ));
    }
    for dependency in dependencies {
        if !is_bounded_text(&dependency.id, 128)
            || dependency.id.trim() != dependency.id
            || dependency.id.starts_with('/')
            || !is_bounded_text(&dependency.version, 64)
            || !is_bounded_text(&dependency.hash, 128)
            || dependency
                .origin
                .as_deref()
                .is_some_and(|origin| origin != "user")
        {
            return Err(OpenError::schema_issue(
                "dependencies",
                "invalid lock entry",
            ));
        }
    }
    Ok(())
}

fn validate_pinned(pinned: &[PinnedRenderMeta]) -> Result<(), OpenError> {
    if pinned.len() > crate::format::MAX_PINNED {
        return Err(OpenError::schema_issue(
            "pinned",
            format!("more than {} pinned renders", crate::format::MAX_PINNED),
        ));
    }
    for render in pinned {
        let valid_entry = !render.entry.contains('/')
            && render.entry.ends_with(".wav")
            && !render.entry.starts_with('.')
            && !render.entry.contains("..")
            && is_bounded_text(&render.entry, 255)
            && render
                .entry
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '));
        let valid_scope = render.scope == "song" || render.scope == "section";
        let valid_section = render.scope != "section"
            || render
                .section
                .as_deref()
                .is_some_and(|section| !section.is_empty() && section.len() <= 128);
        if !valid_entry
            || !valid_scope
            || !valid_section
            || !is_bounded_text(&render.engine, 64)
            || render.created_at.len() > 128
        {
            return Err(OpenError::schema_issue(
                "pinned",
                "invalid pinned render entry",
            ));
        }
    }
    Ok(())
}

fn validate_plugins(manifest: &ProjectManifest) -> Result<(), OpenError> {
    if manifest.plugins.len() > 64 {
        return Err(OpenError::schema_issue(
            "plugins",
            "more than 64 locked plugins",
        ));
    }

    for lock in &manifest.plugins {
        let valid = is_clap_id(&lock.id)
            && (lock.format == "clap" || lock.format == "vst3")
            && is_optional_text(&lock.version, 128)
            && is_optional_text(&lock.vendor, 128)
            && is_optional_text(&lock.name, 128);

        if !valid {
            return Err(OpenError::schema_issue(
                "plugins",
                "invalid plugin lock entry",
            ));
        }
    }

    let frozen: Vec<&FrozenStemMeta> = manifest
        .songs
        .iter()
        .flat_map(|song| song.frozen.iter())
        .collect();

    if frozen.len() > crate::format::MAX_FROZEN {
        return Err(OpenError::schema_issue("frozen", "too many frozen stems"));
    }

    for stem in frozen {
        let valid = is_hex(&stem.hash, 64..=64)
            && is_hex(&stem.fingerprint, 1..=64)
            && is_bounded_text(&stem.track, 128)
            && stem.frames <= 48_000 * 60 * 31;

        if !valid {
            return Err(OpenError::schema_issue(
                "frozen",
                "invalid frozen stem entry",
            ));
        }
    }

    if let Some(settings) = &manifest.settings {
        if settings.portable != "small" && settings.portable != "full" {
            return Err(OpenError::schema_issue(
                "settings",
                "portable is small or full",
            ));
        }
    }

    Ok(())
}

fn validate_files(files: &[WorkspaceFileMeta]) -> Result<(), OpenError> {
    use crate::format::workspace_files::{is_sha256, type_for_media, type_for_name};
    use crate::format::{MAX_WORKSPACE_FILES, MAX_WORKSPACE_FILES_TOTAL};

    if files.len() > MAX_WORKSPACE_FILES {
        return Err(OpenError::schema_issue(
            "files",
            format!("more than {MAX_WORKSPACE_FILES} files"),
        ));
    }

    let mut ids = std::collections::HashSet::new();
    let mut names = std::collections::HashSet::new();
    let mut total: u64 = 0;

    for file in files {
        let named_type = type_for_name(&file.name).map(|file_type| file_type.extension);
        let declared = type_for_media(&file.media_type);
        let declared_type = declared.map(|file_type| file_type.extension);
        let analysis_fits = file.analysis.is_none_or(|analysis| {
            analysis.version > 0 && declared.is_some_and(|file_type| file_type.is_audio())
        });
        let valid = super::ids::is_file_id(&file.id)
            && ids.insert(file.id.as_str())
            && is_file_name(&file.name)
            && names.insert(file.name.to_lowercase())
            && declared_type.is_some()
            && named_type == declared_type
            && analysis_fits
            && file.size > 0
            && declared.is_some_and(|file_type| file.size <= file_type.max_bytes() as u64)
            && is_sha256(&file.sha256)
            && is_bounded_text(&file.added_at, 128);

        if !valid {
            return Err(OpenError::schema_issue(
                "files",
                "invalid or duplicate file entry",
            ));
        }

        total += file.size;
    }

    if total > MAX_WORKSPACE_FILES_TOTAL as u64 {
        return Err(OpenError::schema_issue(
            "files",
            format!("files exceed the {MAX_WORKSPACE_FILES_TOTAL} byte project limit"),
        ));
    }

    Ok(())
}

fn is_file_name(name: &str) -> bool {
    is_bounded_text(name, 512)
        && name.chars().count() <= 128
        && name.trim() == name
        && !name.starts_with('.')
        && !name.contains(['/', '\\'])
}

// CLAP only recommends reverse-DNS ids; vendors ship ids with spaces and commas (sforzando).
pub fn is_clap_id(id: &str) -> bool {
    (1..=255).contains(&id.chars().count())
        && id.trim() == id
        && id.chars().all(|c| !c.is_control() && c != '"')
}

fn is_hex(value: &str, length: std::ops::RangeInclusive<usize>) -> bool {
    length.contains(&value.len())
        && value
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

fn is_bounded_text(value: &str, limit: usize) -> bool {
    !value.is_empty() && is_optional_text(value, limit)
}

pub(crate) fn is_optional_text(value: &str, limit: usize) -> bool {
    value.len() <= limit && !value.chars().any(char::is_control)
}

#[cfg(test)]
mod tests {
    use super::is_clap_id;

    #[test]
    fn plugin_ids_are_any_printable_text_vendors_ship() {
        assert!(is_clap_id("org.surge-synth-team.surge-xt"));
        assert!(is_clap_id("com.Plogue Art et Technologie, Inc.sforzando"));
        assert!(!is_clap_id(""));
        assert!(!is_clap_id(" padded"));
        assert!(!is_clap_id("quote\"d"));
        assert!(!is_clap_id("line\nbreak"));
        assert!(!is_clap_id(&"x".repeat(256)));
    }
}
