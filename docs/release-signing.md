# Release signing

Pushing an annotated tag `v<version>` runs `.github/workflows/release.yml`
in `bigclumsypanda/nodaw-app`: a quick check of the release inputs, native
builds per OS through the official Tauri action, signing where credentials
are configured, the update manifest, SHA-256 checksums and the upload to the
repository's own release, which stays a draft until every platform is in.
It uses the workflow's `GITHUB_TOKEN` with `contents: write` on the jobs that
write the release. Secrets are the only CI source for private signing material;
nothing secret is ever printed or committed.

## Making a release

Every run spends Actions minutes (Windows and macOS count several times),
so a release is one run of a commit that already passed `pnpm check:all`
locally. The only build cache is each platform's compiled Rust dependencies
and model runtimes, and no artifact is kept beyond the AppImage key.

1. Content first, if it changed: [content-publishing.md](content-publishing.md) (the content
   release `content-1` is uploaded from this computer, not by CI).
2. Bump the version in `package.json`, `src-tauri/tauri.conf.json`,
   `src-tauri/Cargo.toml` and the workspace crates (`release:verify` checks
   that the plugin host matches the app).
3. `pnpm check:all`, commit, push.
4. Tag with the release text as the message and push the tag:
   `git tag -a v<version> -F notes.md && git push origin v<version>`.

The tag message is what users read, on the release page and in the app's
"What's new": what changed for them, in their words, never file names,
tools, internals or task ids. The part shown in the app ends with
`<!-- end of in-app notes -->`; below it go the download table and the
first-launch notes.

A failed platform is rebuilt alone: Actions → release → Run workflow with
the tag and that platform; the draft keeps the files of the others.

| Secret                               | Purpose                                                                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `TAURI_SIGNING_PRIVATE_KEY`          | NoDAW's minisign updater key; its public half is `plugins.updater.pubkey`. Installed copies accept only update packages signed with it. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The key's password. The owner keeps both outside every repository.                                                                      |

## Optional signing secrets

| Secret                                          | Platform | Purpose                                                                         |
| ----------------------------------------------- | -------- | ------------------------------------------------------------------------------- |
| `WINDOWS_CERTIFICATE`                           | Windows  | Base64 PFX for Authenticode. Optional: without it the installer ships unsigned. |
| `WINDOWS_CERTIFICATE_PASSWORD`                  | Windows  | PFX password.                                                                   |
| `WINDOWS_CERTIFICATE_THUMBPRINT`                | Windows  | Optional local-dev override; CI derives it from the PFX.                        |
| `APPLE_CERTIFICATE`                             | macOS    | Base64 `.p12` Developer ID Application certificate. Optional.                   |
| `APPLE_CERTIFICATE_PASSWORD`                    | macOS    | `.p12` password.                                                                |
| `KEYCHAIN_PASSWORD`                             | macOS    | Ephemeral CI keychain password.                                                 |
| `APPLE_SIGNING_IDENTITY`                        | macOS    | Set automatically from the imported certificate; do not set manually.           |
| `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` | macOS    | Notarization credentials (app-specific password).                               |
| `APPIMAGE_GPG_KEY`                              | Linux    | ASCII-armored private GPG key for the AppImage. Optional.                       |
| `APPIMAGE_GPG_PASSPHRASE`                       | Linux    | Key passphrase. Required when `APPIMAGE_GPG_KEY` is set.                        |

## Platform modes

- **Windows.** Tauri calls `scripts/sign-windows.ps1` during the build. In CI
  the script imports the PFX from secrets, signs with SHA-256 plus a
  DigiCert timestamp, verifies with `signtool verify`, and removes the
  certificate afterward. A failed signature fails the release.
- **macOS.** Default is ad-hoc signing (`signingIdentity: "-"`): Apple
  Silicon runs the build, but users must still approve the app in Privacy &
  Security. When `APPLE_CERTIFICATE` is configured, CI imports it into an
  ephemeral keychain, signs with the Developer ID Application identity
  (the `APPLE_SIGNING_IDENTITY` env var overrides the config), notarizes,
  and validates the stapled DMG. Trusted mode needs a paid Apple Developer
  Program membership (currently USD 99/year); ad-hoc mode is free.
- **Linux.** The .deb and .rpm name Andrii Plaksin as their maintainer and
  carry AppStream metadata (`src-tauri/assets/linux/`), which Ubuntu's App
  Center and GNOME Software read for the developer's name. When `APPIMAGE_GPG_KEY` is configured, the AppImage is built
  with `SIGN=1` and `APPIMAGETOOL_FORCE_SIGN=1`, so a failed signature
  fails the build. The public key and fingerprint ride along as release
  assets. Without a key the AppImage ships unsigned with SHA-256 checksums.
  Note: AppImage does not verify embedded signatures at launch; users
  verify manually with the AppImage validate tool.

## Plugin host sidecar

`nodaw-plugin-host` ships next to the app as a Tauri sidecar and is signed
with it; macOS needs its own entitlements on the helper only. Bundling,
version checks and the per-platform checklists are in
[plugin-host-packaging.md](architecture/plugin-host-packaging.md).

## Certificate notes

- Prefer a hardware/cloud-backed public-trust certificate for Windows. The
  signing command stays swappable (`bundle.windows.signCommand`): Azure
  Artifact Signing via `artifact-signing-cli` works, but individual
  developer Public Trust validation there is currently limited to the
  US/Canada, so it is not hard-wired for an individual Netherlands release.
- Every release carries `SHA256SUMS` plus `LICENSE.txt` and
  `THIRD_PARTY_NOTICES.txt` inside the bundles.

## Third-party notices

`THIRD_PARTY_NOTICES.txt` covers pnpm production dependencies and every
crate linked into the binary. Regenerate after runtime dependency changes:

```sh
pnpm notices
```

and commit the result. The About modal loads it on demand, so it never
weighs down the main bundle.
