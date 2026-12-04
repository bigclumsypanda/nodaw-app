# Build and release

Signing keys and the release workflow's secrets: [../release-signing.md](../release-signing.md). Content hosting: [../content-publishing.md](../content-publishing.md). Windows builds: [../windows.md](../windows.md).

## Toolchain

- Package manager is **pnpm 12.9.1** (`packageManager`), Node `>=22.13.0`.
- Never use `npm`/`yarn`.

## Dev and build commands

- `pnpm dev` (builds the plugin host helper and fetches the model runtimes (`runtimes:fetch --dev`), then Tauri + Vite through `dev:vite`; the desktop app never loads the wasm engine, so it is not built), `pnpm dev:web` (browser + mock native bridge, no Rust; builds the wasm worklet in the `parity` profile into the wasm parity gate's `target/wasm-parity`, so after `check:wasm` it is a no-op), `pnpm build:web`, `pnpm build:no-bundle` (both builds also build the plugin host sidecar).
- On Linux, `pnpm dev:install-desktop` installs a per-user `.desktop` entry and icon so GNOME shows the app icon for the uninstalled dev build (release packages ship their own).

## Releases

- There is no CI on push or pull requests; every gate must be run locally before declaring a task done.
- Releases ([release-signing.md](../release-signing.md)): pushing an annotated tag `v<version>` runs `.github/workflows/release.yml` in `bigclumsypanda/nodaw-app`, which builds Linux, macOS (14 or newer, Apple Silicon: ONNX Runtime 1.30's minimum) and Windows and publishes the installers, the updater manifest `latest.json` and `SHA256SUMS` to that repository's release (the workflow's `GITHUB_TOKEN`):
  - Update packages are signed with NoDAW's own minisign key (secrets `TAURI_SIGNING_PRIVATE_KEY`/`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; the private half stays with the maintainers, never in a repository).
- Every run spends Actions minutes, so tag once per release and only after `pnpm check:all` passed: the quality job checks the release inputs only, the only build cache is each platform's compiled Rust dependencies and model runtimes (`Swatinem/rust-cache`, saved only after a successful build; the workspace's own crates rebuild every time) and no artifact is kept beyond the AppImage key.
- The tag message is the release text and the public README speaks to users: what changed for them, never internals, file or tool names or task ids; the in-app part ends with `<!-- end of in-app notes -->`.
- Versions and tags are plain numbers (Windows installers reject pre-release suffixes); the product stage `APP_VERSION_STAGE` goes into release titles and installer names.
- Author metadata (publisher, copyright, Cargo `authors`) is Andrii Plaksin; the .deb and .rpm carry AppStream metadata (`src-tauri/assets/linux/app.nodaw.desktop.metainfo.xml`) so Ubuntu's App Center names the developer.

## Identity that never changes

- Never change the bundle `identifier` (`app.nodaw.desktop`), the updater key or the release repository.

## Origin

- NoDAW was bootstrapped from NoSVG 0.1.6 (commit `7b30782`, `github.com/bigclumsypanda/nosvg`), without its vector document model, drawing tools, canvas, exports and project reference library.
- NoDAW's identity is separate from NoSVG's: `app.nodaw.desktop`, its own keyring service and account, `nodaw.db`, MCP server `nodaw` on port 7440, the `.nodaw` association, its updater key and release repository.

## NoSVG data

- Data written by NoSVG is not migrated into NoDAW.
