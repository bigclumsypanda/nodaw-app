mod archive;
mod index;
mod job;
mod transfer;

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri_plugin_http::reqwest;

pub use index::{validate_url, ContentIndex, IndexFile, IndexPack};
pub use job::PackDownload;
pub use transfer::Transfer;

use index::MAX_INDEX_BYTES;

#[derive(Debug)]
pub enum DownloadError {
    Cancelled,
    Failed(String),
}

impl std::fmt::Display for DownloadError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Cancelled => formatter.write_str("download canceled"),
            Self::Failed(message) => formatter.write_str(message),
        }
    }
}

#[derive(Default)]
pub struct DownloadRegistry {
    index: Mutex<Option<(String, ContentIndex)>>,
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl DownloadRegistry {
    pub fn remember_index(&self, url: &str, index: ContentIndex) {
        if let Ok(mut slot) = self.index.lock() {
            *slot = Some((url.to_owned(), index));
        }
    }

    pub fn indexed_pack(&self, id: &str) -> Result<IndexPack, String> {
        let slot = self
            .index
            .lock()
            .map_err(|_| "content index lock is poisoned".to_owned())?;
        let (_, index) = slot
            .as_ref()
            .ok_or("the content index has not been loaded")?;

        index
            .pack(id)
            .cloned()
            .ok_or_else(|| format!("pack `{id}` is not in the content index"))
    }

    pub fn start(&self, id: &str) -> Result<Arc<AtomicBool>, String> {
        let mut running = self
            .running
            .lock()
            .map_err(|_| "download lock is poisoned".to_owned())?;

        if running.contains_key(id) {
            return Err(format!("pack `{id}` is already downloading"));
        }

        let flag = Arc::new(AtomicBool::new(false));

        running.insert(id.to_owned(), flag.clone());

        Ok(flag)
    }

    pub fn finish(&self, id: &str) {
        if let Ok(mut running) = self.running.lock() {
            running.remove(id);
        }
    }

    pub fn cancel(&self, id: &str) -> bool {
        let Ok(running) = self.running.lock() else {
            return false;
        };

        running
            .get(id)
            .map(|flag| flag.store(true, Ordering::Relaxed))
            .is_some()
    }
}

pub fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("NoDAW/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|error| format!("cannot create the HTTP client: {error}"))
}

pub async fn fetch_index(client: &reqwest::Client, url: &str) -> Result<ContentIndex, String> {
    let bytes = fetch_bounded(client, url, MAX_INDEX_BYTES).await?;
    let text =
        String::from_utf8(bytes).map_err(|_| "the content index is not UTF-8 text".to_owned())?;

    ContentIndex::parse(&text)
}

pub async fn fetch_verified(client: &reqwest::Client, file: &IndexFile) -> Result<Vec<u8>, String> {
    use sha2::{Digest, Sha256};

    let bytes = fetch_bounded(client, &file.url, file.bytes).await?;

    if bytes.len() as u64 != file.bytes || format!("{:x}", Sha256::digest(&bytes)) != file.sha256 {
        return Err(format!("{} does not match the content index", file.url));
    }

    Ok(bytes)
}

async fn fetch_bounded(
    client: &reqwest::Client,
    url: &str,
    max_bytes: u64,
) -> Result<Vec<u8>, String> {
    validate_url(url)?;

    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|error| format!("cannot reach {url}: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("{url} answered {}", response.status()));
    }

    let mut bytes = Vec::new();

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("download of {url} broke off: {error}"))?
    {
        bytes.extend_from_slice(&chunk);

        if bytes.len() as u64 > max_bytes {
            return Err(format!("{url} is larger than expected"));
        }
    }

    Ok(bytes)
}
