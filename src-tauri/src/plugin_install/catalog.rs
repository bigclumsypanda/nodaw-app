// Built into the app, so the webview can only ask for a catalog id, never for a URL.

use serde::{Deserialize, Serialize};

use crate::content::download::IndexFile;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CatalogDownload {
    pub url: String,
    pub sha256: String,
    pub bytes: u64,
    pub archive: String,
}

impl CatalogDownload {
    pub fn file(&self) -> IndexFile {
        IndexFile {
            url: self.url.clone(),
            bytes: self.bytes,
            sha256: self.sha256.clone(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CatalogContent {
    pub download: CatalogDownload,
    pub from: String,
    pub to: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CatalogEntry {
    pub id: String,
    pub name: String,
    pub vendor: String,
    pub version: String,
    pub kind: String,
    pub about: String,
    pub licence: String,
    pub licence_url: Option<String>,
    pub homepage: String,
    pub download: CatalogDownload,
    pub files: Vec<String>,
    #[serde(default)]
    pub content: Option<CatalogContent>,
    #[serde(default)]
    pub terms: Option<String>,
    #[serde(default)]
    pub min_glibc: Option<String>,
}

impl CatalogEntry {
    pub fn bytes(&self) -> u64 {
        self.download.bytes
            + self
                .content
                .as_ref()
                .map_or(0, |content| content.download.bytes)
    }
}

pub fn entries() -> Vec<CatalogEntry> {
    let text = if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        include_str!("catalog.json")
    } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        include_str!("catalog-windows.json")
    } else {
        return Vec::new();
    };

    serde_json::from_str(text).expect("the built-in plugin catalog parses")
}

pub fn entry(id: &str) -> Option<CatalogEntry> {
    entries().into_iter().find(|entry| entry.id == id)
}
