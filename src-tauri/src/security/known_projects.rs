use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const KNOWN_PROJECTS_FILE: &str = "known-projects.json";
pub const MAX_KNOWN_PROJECTS: usize = 512;
const KNOWN_VERSION: u32 = 1;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct KnownFile {
    version: u32,
    projects: Vec<PathBuf>,
}

#[derive(Debug)]
pub struct KnownProjects {
    file: PathBuf,
}

impl KnownProjects {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            file: app_data_dir.join(KNOWN_PROJECTS_FILE),
        }
    }

    pub fn exists(&self) -> bool {
        self.file.exists()
    }

    pub fn load(&self) -> Vec<PathBuf> {
        std::fs::read(&self.file)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<KnownFile>(&bytes).ok())
            .filter(|known| known.version == KNOWN_VERSION)
            .map(|known| known.projects)
            .unwrap_or_default()
    }

    pub fn contains(&self, resolved: &Path) -> bool {
        self.load().iter().any(|known| known == resolved)
    }

    pub fn record<I: IntoIterator<Item = PathBuf>>(&self, paths: I) -> Result<(), String> {
        let mut projects = self.load();

        for path in paths {
            let Ok(resolved) = dunce::canonicalize(&path) else {
                continue;
            };

            if !is_project_file(&resolved) {
                continue;
            }

            projects.retain(|known| *known != resolved);
            projects.push(resolved);
        }

        let keep = projects.len().saturating_sub(MAX_KNOWN_PROJECTS);
        let text = serde_json::to_vec(&KnownFile {
            version: KNOWN_VERSION,
            projects: projects.split_off(keep),
        })
        .map_err(|error| error.to_string())?;

        if let Some(parent) = self.file.parent() {
            crate::filesystem::ensure_directory(parent).map_err(|error| error.to_string())?;
        }

        crate::filesystem::atomic_write(&self.file, &text).map_err(|error| error.to_string())
    }

    pub fn record_args(&self, args: &[String], cwd: &str) -> Result<(), String> {
        let base = Path::new(cwd);
        let paths: Vec<PathBuf> = args
            .iter()
            .skip(1)
            .filter(|arg| !arg.starts_with('-'))
            .map(|arg| base.join(arg))
            .filter(|path| is_project_file(path))
            .collect();

        if paths.is_empty() {
            return Ok(());
        }

        self.record(paths)
    }

    pub fn seed_once(&self, database: &Path) {
        if self.exists() {
            return;
        }

        let indexed =
            tauri::async_runtime::block_on(indexed_projects(database)).unwrap_or_default();

        if let Err(error) = self.record(indexed) {
            log::warn!("known projects not seeded: {error}");
        }
    }
}

fn is_project_file(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("nodaw"))
}

async fn indexed_projects(database: &Path) -> Result<Vec<PathBuf>, sqlx::Error> {
    use sqlx::{ConnectOptions as _, Row as _};

    if !database.is_file() {
        return Ok(Vec::new());
    }

    let mut connection = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(database)
        .read_only(true)
        .connect()
        .await?;
    let rows = sqlx::query("SELECT file_path FROM project_files LIMIT 4096")
        .fetch_all(&mut connection)
        .await?;

    Ok(rows
        .iter()
        .filter_map(|row| row.try_get::<String, _>("file_path").ok())
        .map(PathBuf::from)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("nodaw-known-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();

        dunce::canonicalize(path).unwrap()
    }

    #[test]
    fn remembers_existing_projects_only_the_newest_last() {
        let dir = temp_dir("record");
        let known = KnownProjects::new(&dir.join("data"));
        let song = dir.join("song.nodaw");
        let other = dir.join("other.nodaw");

        std::fs::write(&song, b"PK").unwrap();
        std::fs::write(&other, b"PK").unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        std::fs::create_dir_all(dir.join("x")).unwrap();

        known
            .record([
                song.clone(),
                dir.join("notes.txt"),
                dir.join("missing.nodaw"),
                other.clone(),
                dir.join("x/../song.nodaw"),
            ])
            .unwrap();

        assert_eq!(known.load(), vec![other.clone(), song.clone()]);
        assert!(known.contains(&song));
        assert!(!known.contains(&dir.join("notes.txt")));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_os_open_records_its_project_arguments() {
        let dir = temp_dir("args");
        let known = KnownProjects::new(&dir.join("data"));

        std::fs::write(dir.join("song.nodaw"), b"PK").unwrap();

        let args = ["nodaw", "--flag", "song.nodaw", "other.nodaw"].map(String::from);

        known.record_args(&args, &dir.to_string_lossy()).unwrap();

        assert_eq!(known.load(), vec![dir.join("song.nodaw")]);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn seeding_reads_the_earlier_index_once() {
        let dir = temp_dir("seed");
        let known = KnownProjects::new(&dir.join("data"));
        let song = dir.join("song.nodaw");
        let later = dir.join("later.nodaw");
        let database = dir.join("nodaw.db");

        std::fs::write(&song, b"PK").unwrap();
        std::fs::write(&later, b"PK").unwrap();
        tauri::async_runtime::block_on(async {
            use sqlx::ConnectOptions as _;

            let mut connection = sqlx::sqlite::SqliteConnectOptions::new()
                .filename(&database)
                .create_if_missing(true)
                .connect()
                .await
                .unwrap();

            sqlx::query("CREATE TABLE project_files (file_path TEXT NOT NULL)")
                .execute(&mut connection)
                .await
                .unwrap();
            sqlx::query("INSERT INTO project_files (file_path) VALUES (?)")
                .bind(song.to_string_lossy().into_owned())
                .execute(&mut connection)
                .await
                .unwrap();
        });

        known.seed_once(&database);
        assert_eq!(known.load(), vec![song.clone()]);

        tauri::async_runtime::block_on(async {
            use sqlx::ConnectOptions as _;

            let mut connection = sqlx::sqlite::SqliteConnectOptions::new()
                .filename(&database)
                .connect()
                .await
                .unwrap();

            sqlx::query("INSERT INTO project_files (file_path) VALUES (?)")
                .bind(later.to_string_lossy().into_owned())
                .execute(&mut connection)
                .await
                .unwrap();
        });

        known.seed_once(&database);
        assert_eq!(known.load(), vec![song]);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
