# Publishing content packs

Content belongs to the NoDAW version: what packs exist, their versions,
sizes, licenses and the sha256 of every file live in the **content index**
built into the app (`src-tauri/resources/content-index.json`,
read by `content.index`), so a NoDAW version installs exactly the content it
was tested with. The repository `bigclumsypanda/nodaw-app` publishes the releases, and its
GitHub Releases host what NoDAW itself publishes:

- **the content release** (`content-<n>`, titled "Studio content", published
  but never marked Latest, kept across app versions): the instrument and gear
  pack archives (one zip per pack, 1 GiB parts), their demo clips, NoDAW's
  model conversions (the ONNX exports) and the texts it writes (credits,
  provenance), one file per content-addressed name;
- **each version's release** (`v<version>`): the installers only, so the
  page a user downloads from lists nothing else.

Model files their authors publish in a form the app runs (Basic Pitch,
SwiftF0, Whisper, Stable Audio's GGUFs, license texts) download from the
authors' own addresses, pinned to a commit, so no one host carries every
download. The index needs tagged, stable addresses only (never
`releases/latest`). A developer build can read another published index
with `NODAW_CONTENT_INDEX_URL=https://…/content-index.json` (a debug build
also takes `http://127.0.0.1:<port>/…`, a publish folder served locally).

The runtimes that run the models (ONNX Runtime, libnodaw_whisper, libsa3)
are not content: they ship inside the installer (`pnpm runtimes:fetch`,
[model-packs.md](architecture/model-packs.md)).

Before the first release the bundled index is empty: the Content page and
the Studio setup offer no packs (free plugins still install), and a developer
installs packs locally with `pnpm content:fetch --install`.

## 1. Build and measure every pack

```sh
pnpm content:fetch --all
```

This downloads every pinned source, verifies its archive sha256 and license,
and builds measured packs into `~/.cache/nodaw/content`. A pack without
measured levels or tuning fails here; see CLAUDE.md (content packs) for the
measuring pass of a new pack.

## 2. Render the demo clips (optional)

```sh
cargo run -p nodaw-dsp --release --example pack_demo -- ~/.cache/nodaw/content ~/nodaw-content-demos
```

Each pack gets a six-second WAV (`<pack id>.wav`): its first instrument plays
a phrase, a drum kit a two-bar groove, normalized to −1 dBFS. Packs without a
clip are published without one; the Content page then shows no play button.

## 3. Produce the release folder

```sh
pnpm content:fetch --all --publish target/release-content/publish \
  --base-url https://github.com/bigclumsypanda/nodaw-app/releases/download/content-1 \
  --models-base-url https://github.com/bigclumsypanda/nodaw-app/releases/download/content-1 \
  [--previous <the last published content-index.json>] \
  [--demos <folder with demo clips>]
```

Run it on Linux: the model packs' ONNX exports need `uv` (and are not yet
checked on macOS). The folder receives:

- `release/`: one zip per instrument or gear pack
  (`<id>-<version>-<revision>.zip`, audio stored, text deflated), split into
  `.zip.001`, `.zip.002`… parts when larger than 1 GiB (GitHub release
  assets stop at 2 GiB), and the demo clips;
- `models/`: the model pack files NoDAW hosts, named
  `<sha256 prefix>-<file name>`;
- `content-index.json`: every pack's tier, summary, license, instrument or
  model summary and installed size; an archive's parts with their sha256; a
  model pack's manifest and each file's sources.

**Nothing is published twice.** Against `--previous` (default: the index
bundled in the checkout) a pack archive whose revision is already listed
keeps its parts and demo, and a model file whose content-addressed name is
already listed keeps its address, whatever release it is in. Only the new
files are written to `release/` and `models/`. Rebuilding the conversions
rarely changes their bytes; when it does, the new files get new names and
join the same content release.

`--base-url` and `--models-base-url` must be the addresses the files will
have once uploaded; the index lists absolute URLs.

## 4. Upload

1. Build the index into the app and commit it with the version being
   released:

   ```sh
   pnpm content:bundle-index target/release-content/publish/content-index.json
   ```

   It refuses an index whose parts do not come from a tagged release.

2. Upload the new files from this computer (no CI run: the files are already
   here, and a build runner would only download them again):

   ```sh
   gh release upload content-1 target/release-content/publish/release/* --repo bigclumsypanda/nodaw-app
   gh release upload content-1 target/release-content/publish/models/* --repo bigclumsypanda/nodaw-app
   ```

   The content release was created once, published and not Latest (the
   updater reads `releases/latest`), with a note telling users that NoDAW
   downloads these files itself:

   ```sh
   gh release create content-1 --repo bigclumsypanda/nodaw-app --target main --title "Studio content" --latest=false --notes-file <notes>
   ```

   A new `content-<n>` is only needed when one release would pass GitHub's
   limit of 1000 assets.

3. Build the app afterward (`content.index` embeds the file at compile time).

## Updates

A rebuilt pack gets a new `revision` (the hash of its manifest), so the app
offers **Update** even when the upstream version is unchanged. Projects that
locked the previous pack keep playing with the installed one, show a
"pack changed" warning and re-lock with their next edit. A new app version
brings the new index; the content release must stay online, since older app
versions keep downloading from it.

## Tiers

| Tier          | Offered                                          |
| ------------- | ------------------------------------------------ |
| `core`        | at first run, with one consent for the whole set |
| `recommended` | when a style card is added or a song is created  |
| `optional`    | on demand in Content → Available                 |
| `share-alike` | on demand, labeled; never recommended            |

The tier of each pack is set in `scripts/content/catalog/*.mjs` (`tier`), the
General MIDI pack's in `scripts/content/gm-catalog.mjs`.
