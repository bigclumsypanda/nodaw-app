// OS-aware download links. The only network request of the page: GitHub's public API for the latest
// release. Without it every link stays on the Releases page.

const RELEASE_API = "https://api.github.com/repos/bigclumsypanda/nodaw-app/releases/latest";
const DOWNLOAD_PREFIX = "https://github.com/bigclumsypanda/nodaw-app/releases/download/";
const TIMEOUT_MS = 6000;

// Exact endings, so the .sig files and the .app.tar.gz update package never match.
const ASSETS = [
  { key: "windows", suffix: "_x64-setup.exe", label: "Download for Windows" },
  { key: "mac", suffix: "_aarch64.dmg", label: "Download for macOS", note: "For Macs with Apple Silicon and macOS 14 or newer. " },
  { key: "appimage", suffix: "_amd64.AppImage", label: "Download for Linux", note: "The AppImage runs on most distributions; .deb and .rpm are below. " },
  { key: "deb", suffix: "_amd64.deb" },
  { key: "rpm", suffix: "_x86_64.rpm" },
];

function detectSystem()
{
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const agent = navigator.userAgent || "";
  const text = `${platform} ${agent}`;

  if (/android|iphone|ipad|ipod/i.test(text)) {
    return "mobile";
  }

  if (/win/i.test(platform) || /windows/i.test(agent)) {
    return "windows";
  }

  if (/mac/i.test(text)) {
    return "mac";
  }

  if (/linux|x11|cros/i.test(text)) {
    return "appimage";
  }

  return "unknown";
}

export function setUpDownloads()
{
  const system = detectSystem();
  const known = ASSETS.find((asset) => asset.key === system && asset.label);
  const primary = document.querySelector("[data-dl-primary]");
  const label = document.querySelector("[data-dl-label]");
  const meta = document.querySelector("[data-dl-meta]");

  if (known && label) {
    label.textContent = known.label;
    document.querySelector(`[data-asset="${system}"]`)?.classList.add("is-yours");
  }

  if (system === "mobile" && primary && label && meta) {
    label.textContent = "See the desktop downloads";
    primary.setAttribute("href", "#download");
    meta.textContent = "NoDAW is a desktop app for Windows, macOS on Apple Silicon and Linux.";
  }

  loadRelease().then((release) => {
    if (release) {
      applyRelease(release, system);
    }
  });
}

async function loadRelease()
{
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(RELEASE_API, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });

    if (!response.ok) {
      return null;
    }

    const release = await response.json();

    return release && Array.isArray(release.assets) ? release : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function versionOf(release)
{
  if (typeof release.name === "string" && release.name.trim() !== "") {
    return release.name.replace(/^NoDAW\s+/i, "").trim();
  }

  return String(release.tag_name || "").replace(/^v/, "");
}

function applyRelease(release, system)
{
  const version = versionOf(release);

  if (version) {
    for (const node of document.querySelectorAll("[data-version]")) {
      node.textContent = `· ${version}`;
    }

    for (const node of document.querySelectorAll("[data-version-long]")) {
      node.textContent = `The current release is ${version}. Every file comes from GitHub.`;
    }
  }

  for (const asset of ASSETS) {
    const file = release.assets.find((candidate) => typeof candidate.name === "string" && candidate.name.endsWith(asset.suffix));
    const row = document.querySelector(`[data-asset="${asset.key}"]`);

    if (!file || !row || typeof file.browser_download_url !== "string" || !file.browser_download_url.startsWith(DOWNLOAD_PREFIX)) {
      continue;
    }

    const name = row.querySelector("[data-asset-name]");
    const size = row.querySelector("[data-asset-size]");
    const link = row.querySelector("[data-asset-link]");

    if (name) {
      name.textContent = file.name;
    }

    if (size) {
      size.textContent = formatSize(file.size);
    }

    link?.setAttribute("href", file.browser_download_url);

    if (asset.key === system) {
      document.querySelector("[data-dl-primary]")?.setAttribute("href", file.browser_download_url);
      const meta = document.querySelector("[data-dl-meta]");

      if (meta) {
        meta.textContent = `${version}, ${formatSize(file.size)}. ${asset.note || ""}Other systems are listed under Download. MIT license, no account to create.`;
      }
    }
  }
}

function formatSize(bytes)
{
  return typeof bytes === "number" && Number.isFinite(bytes) ? `${(bytes / 1_000_000).toFixed(0)} MB` : "";
}
