# NoDAW

**NoDAW** is a desktop, AI-first workstation for instrumental music and sound effects. It is not a conventional DAW with AI bolted on and not a cockpit of buttons: people work with sections, tracks, variants, macros and chat; the agent works through a compact, structured tool set over a text score, and a purpose-built audio engine turns any intent into near-studio-quality audio.

This file holds the rules for every task. How each subsystem works is in [`docs/architecture/`](docs/architecture/); read the page for the area you touch before changing it.

## Core principles

1. **Intent over notes** — the model writes harmony, patterns, generators and roles; the engine expands them deterministically.
2. **The quality floor lives in the engine** — instruments, performance, mix and master defaults make even weak models sound good; stronger models compose better.
3. **The score is the source of truth** — the score text is canonical; metadata never affects audio; audio is a cache.
4. **The agent edits by tools and stable ids** — targeted, batched operations on tracks, sections and clips; no full rewrites, no tool call per note.
5. **The model can "hear"** — `listen` returns a compact analysis (plus spectrogram or audio for capable models).
6. **Everything the agent makes is reachable** — every note, sound, control and mix move is editable in the UI.
7. **Untrusted code is sandboxed; ears are protected** — model- or user-written DSP runs only in a sandbox; an always-on safety stage guards the output.
8. **Reversible** — every change goes through Undo/Redo history.
9. **Local-first, OpenAI-compatible AI** — one embedded agent runtime with a configurable endpoint, model and optional token, local endpoints included.
10. **Permissive licenses only** — no GPL/AGPL code in the binary, LGPL only dynamically loaded, per-sample licenses for content packs.

## Tech stack

| Layer | Technology |
| --- | --- |
| Desktop shell | Tauri 2 + Rust |
| Frontend | React + TypeScript + Vite |
| UI | shadcn/ui, React Resizable, assistant-ui (chat) |
| AI runtime | `@earendil-works/pi-agent-core` agent + `@earendil-works/pi-ai` providers in the webview |
| Music model | Score DSL, theory and generators in TypeScript (`src/Domain/Music`, score language v0); RenderPlan compiler and playback session in `src/Application/Audio` |
| Audio engine | Rust DSP crate `crates/dsp` (no Tauri deps, `libm` math); `crates/dsp-wasm` runs it in an AudioWorklet for `dev:web` and native/wasm parity; General MIDI through `rustysynth` (vendored, `vendor/rustysynth`); Airwindows, CloudSeed, Rings, Elements and Clouds (all MIT) from `crates/fx-sys` (native only); cpal playback, transport and telemetry in `src-tauri/src/playback` |
| Plugins | CLAP and VST3 in the `nodaw-plugin-host` helper process (`crates/plugin-host`, `crates/plugin-ipc`) |
| Storage | SQLite (index, history, chat); projects are single `.nodaw` files |
| Secrets | Stronghold vault |
| Localization | i18next (English only, extensible) |

## Commands

- Package manager is **pnpm 12.9.1** (`packageManager`), Node `>=22.13.0`. Never use `npm` or `yarn`. Rust is pinned in `rust-toolchain.toml` (`1.96.1`); do not track `stable`.
- `pnpm dev` (builds the plugin host helper, fetches the model runtimes with `runtimes:fetch --dev`, then Tauri + Vite through `dev:vite`), `pnpm dev:web` (browser + mock native bridge, no Rust; builds the wasm worklet), `pnpm build:web`, `pnpm build:no-bundle`. On Linux, `pnpm dev:install-desktop` installs a per-user `.desktop` entry for the dev build.
- Single test file: `pnpm exec vitest run <path>`; single test: add `-t "<name>"`. Coverage: `pnpm test:coverage`. Fully isolated run: `pnpm test:isolated`. Translations only: `pnpm check:i18n`.
- `pnpm format` runs **dprint** for TS/JS (`dprint.json`: Allman declaration braces, same-line control flow, always-braced bodies, 200-column lines), then **Prettier** for the rest.
- Sound benchmark `pnpm bench:sound`, preset review `pnpm bench:presets`, content `pnpm content:fetch`/`content:report`, NAM fixtures `pnpm nam:reference`, Faust `pnpm faust:generate`: see [testing.md](docs/architecture/testing.md), [content-packs.md](docs/architecture/content-packs.md), [amp-and-cabinet.md](docs/architecture/amp-and-cabinet.md), [faust.md](docs/architecture/faust.md).

## Quality gates

A change is done when all of these pass locally (`.github/workflows/ci.yml` runs them only on demand; it is not triggered by pushes or pull requests):

```bash
pnpm check               # typecheck, lint, tests in parallel
pnpm check:rust          # cargo fmt --check, clippy -D warnings, cargo nextest in tiers
pnpm check:wasm          # wasm build + native/wasm sample-stream parity
pnpm check:cross         # clippy for the two other platforms (pure-Rust crates)
pnpm knip                # dead files, exports, dependencies (exit 1 = findings)
pnpm format:check        # dprint + Prettier
pnpm check:architecture  # module/class size, no catch-all folders
pnpm check:all           # every gate above side by side, with a duration summary
pnpm release:verify      # release inputs, before tagging
```

- TS is strict with `noUnusedLocals`/`noUnusedParameters`, `noUncheckedIndexedAccess` and `verbatimModuleSyntax` (use `import type`): an un-exported but unused declaration is an error. Type-aware ESLint includes `import-x/no-cycle`.
- `pnpm check:module-size` fails on a hand-written module over ~700 lines or a class over 250 lines unless `scripts/module-size-allowlist.json` gives a reason (`entries`, `classEntries`).
- No `utils`/`helpers`/`common`/`misc`/`services` catch-all folders or files.
- `pnpm check:rust` picks its test tier from the changed paths (`default`, `render`, `full`); `pnpm check:rust:full` forces the content acceptances. Details in [testing.md](docs/architecture/testing.md).

## Build traps

- Windows needs CMake for the native C++ crates and runtimes; point `CMAKE` at cmake.org's CMake when another one is first on `PATH` ([windows.md](docs/windows.md)).
- `pnpm check:rust` runs tests through `cargo nextest`; `pnpm install` does not install it (`cargo install cargo-nextest`).
- The model runtimes (ONNX Runtime, whisper, sa3, LAME) live in the gitignored `src-tauri/runtimes/`; `pnpm dev` and the builds fetch them, a bare `cargo` build does not (`pnpm runtimes:fetch`).
- Never run `cargo` while `pnpm dev` is rebuilding: two builds corrupt the incremental artifacts.
- `check:wasm` and `dev:web` share `target/wasm-parity`; `check:rust` lints in its own `target/clippy`.
- Tauri JS packages (`@tauri-apps/*`) and their Rust crates move together: `tauri build` refuses mismatched major/minor versions.
- Never change the bundle `identifier` (`app.nodaw.desktop`), the updater public key or the release repository: installed copies keep their data there and accept only packages signed with the key. See [build-and-release.md](docs/architecture/build-and-release.md).
- RenderPlan TypeScript bindings under `src/Application/Audio/Types/**` are generated by `ts-rs` (`cargo test` writes them) and Faust code under `crates/dsp/src/faust_gen/` by `pnpm faust:generate`: committed, never edited by hand.

## Architecture boundaries (lint-enforced)

Top-level modules under `src/`: `Views` (presentation — `Components`/`Containers`/`Pages`/`Hooks`/`Models`/`Providers`/`Layouts`/`Translations`/`Lib`/`Config`), `Application` (use cases + `Ports`), `Domain` (pure model), `Infrastructure` (native, persistence and AI adapters), `Shared` (business-agnostic helpers) and `Composition` (composition root). Folders are PascalCase. Dependencies point `Views → Application → Domain → Shared`, `Composition → Application/Domain/Shared/Infrastructure`, `Infrastructure → Application/Ports/Domain/Shared`.

- `src/Domain/**` is pure TypeScript: no React, Tauri, application, infrastructure, views or composition imports.
- Only `src/Infrastructure/Native/Tauri/**` imports `@tauri-apps/*` or `tauri-plugin-*`; everything else uses the typed `NativeBridge` ports (`src/Application/Ports/**`).
- `src/Views/**` never imports `Infrastructure` or `Composition`; it may read the composition-level context hooks in `src/Views/Providers`. `src/main.tsx` is the only entry that composes `Views` + `Composition`.
- Feature slices inside a Views purpose folder do not import each other's internals; shared work moves to `Application` or `Views/Layouts`.
- Path alias `@/*` → `src/*`.
- `crates/dsp` is the engine core: no Tauri dependencies, `libm` math. `crates/dsp-wasm` stays a thin wasm32 wrapper. Agent and score logic never move into Rust; `src-tauri/src/mcp_server` is protocol only.

## Rules that are easy to break

- **One tool set, two transports.** Agent tools are assembled only in `src/Application/Agents/Tools/AgentToolSetFactory.ts` (names in `AgentToolNames.ts`) and serve both the chat (`PiProjectAgentRunner`) and the MCP server (`McpServerToolSetProvider`). Never register a product tool in one path only. The exceptions are the chat assistant's ways of asking the user (`CHAT_ONLY_TOOL_NAMES`: `ask_question`, `offer_sounds`) and the MCP-only tools. When the system prompt or turn context changes, update `get_project_context` and the MCP server instructions in the same change. See [agent-tools.md](docs/architecture/agent-tools.md), [mcp-server.md](docs/architecture/mcp-server.md).
- **The score is canonical; the agent edits by tools.** Mutations go through score commands with revisions (`MutationInputEnricher`, `AgentRevisionChain`); batches keep what applies and report the rest under `notApplied`. Everything the agent puts into a project must be editable in the app.
- **Undo for every mutation.** Every user and agent edit is one Undo step; song switching is session state, not an edit. Undoable destructive actions run at once without a confirmation modal.
- **The edit lock.** While a song plays or an agent turn runs (`EditLockingAgentRunner`; an MCP client's edits in a row and 10 s after, `McpServerEditLockHold`), `ProjectEditLock` holds the user's edits; only faders, mute/solo, transport, selection and viewing stay live. Editing controls read it through `useEditLock`. See [projects-and-songs.md](docs/architecture/projects-and-songs.md).
- **The audio thread.** No allocations, locks or file I/O on the process path of `crates/dsp`, the playback callback or the plugin helper's audio thread. Instruments and effects are factory-built trait objects: a new voice or effect is a new factory kind, never an edit to the engine loop. See [audio-engine.md](docs/architecture/audio-engine.md), [realtime-playback.md](docs/architecture/realtime-playback.md).
- **Native/wasm parity.** The engine's pure-Rust paths produce the same samples natively and in wasm (`pnpm check:wasm` fails on any difference), and automation is bit-identical for any block size. Native-only effects and instruments report `EffectSubstituted`/`InstrumentSubstituted` in the wasm build.
- **Plugins only in the helper.** CLAP and VST3 code loads only in `nodaw-plugin-host`, one process per instance; only Rust starts it, with a cleared environment. See [plugin-host.md](docs/architecture/plugin-host.md).
- **Untrusted content and paths.** The webview names no file the native side reads or writes without a native pick behind it (`PathGuard`, `FolderGrants`); the assistant's named paths count as picks only through `PathGuard::register_named`. Pack manifests, project files, SFZ, `.nam`, IRs and plugin states are bounded and validated. See [assistant-file-access.md](docs/architecture/assistant-file-access.md).
- **Secrets.** Provider secrets live only in Stronghold through the Pi `CredentialStore`; never in localStorage, SQLite, project files, chat history or logs. Keyless endpoints never get a fabricated `Authorization` header. See [credentials.md](docs/architecture/credentials.md).
- **Content licenses.** Every pack source pins repository, commit, archive hash and license; CC-BY packs credit author, deed and changes; packs whose terms forbid redistribution are built on the user's computer (`publish: false`). Projects record content and plugin locks; a missing pack fails a benchmark instead of being substituted. See [content-packs.md](docs/architecture/content-packs.md).
- **Hidden A/B comparison.** `SHOW_AB_COMPARISON` in `src/Views/Config/AppConfig/Config/HiddenFeatures.ts` stays false; no agent or MCP tool exposes A/B. Keep it hidden unless the maintainers decide otherwise.
- **Macros by default.** The agent declares user-facing controls (macros) on every track it writes; the prompt and tool schemas are responsible for that. Tool descriptions are short and say plainly what the tool is and when to use it.

## Backward compatibility

NoDAW has public releases: what a released build wrote keeps working in every later one.

- The SQLite schema is append-only: never edit, reorder or squash a migration in `src/Application/Persistence/Config/Migrations.ts`; add `version: N + 1`. See [persistence.md](docs/architecture/persistence.md).
- `.nodaw` files keep sequential in-memory format migrations: a file of a released format version opens in every later build. v3 is the first released format. See [projects-and-songs.md](docs/architecture/projects-and-songs.md).
- Project config, stored preferences, chat records and secure-store entries keep a read path for every previous shape. Persisted keys and wire names are never renamed.
- Data written by NoSVG is not migrated. NoDAW's identity is separate from NoSVG's: `app.nodaw.desktop`, its own keyring service and account, `nodaw.db`, MCP server `nodaw` on port 7440, the `.nodaw` association, its updater key and release repository.

## Platforms

One `main` branch builds Linux, Windows and macOS; Linux is the reference platform. Platform code lives in its own module (one file per platform behind one API, chosen once by `cfg_attr(... path = ...)`); every platform gets a branch, also the unimplemented ones; a feature you touch that is missing on your OS is implemented there or recorded as a follow-up. Code checked on one platform only says so in a comment. Windows plugins through Wine and yabridge are paused behind the `windows-plugin-bridge` feature. See [platforms.md](docs/architecture/platforms.md), [windows.md](docs/windows.md), [macos-plugin-gaps.md](docs/macos-plugin-gaps.md).

## Testing

- Frontend tests live in `tests/`, mirroring `src/`; shared setup, fakes and cross-cutting suites in `tests/Support/` (`@test/*`). Never colocate tests under `src/**`.
- `*.test.ts` run in node, `*.test.tsx` in jsdom. Workers run without per-file isolation: module state survives between files, so use unique fixture values.
- `tests/Support/MissingTranslationGuard.ts` fails any test that renders a key the English resources lack.
- Check UI work in the running app: debug builds register `tauri-plugin-mcp-bridge`, which the `tauri-test` MCP server (`@hypothesi/tauri-mcp-server`, see `.mcp.json`) drives. Start `pnpm dev`, call `driver_session` (WebSocket `localhost:9223`), then use the `webview_*` tools.
- Lean tests: no tests of trivia, no near-duplicates; update or delete tests of replaced behavior. See [testing.md](docs/architecture/testing.md).

## UI

- shadcn/ui is the base for every surface. Reuse `src/Views/Components/Ui/**` (list it, or run `pnpm dlx shadcn@latest info`); add missing pieces with `pnpm dlx shadcn@latest add <component>`, after `shadcn add`, review the file: fix its `cn` import (the CLI writes a bare `from "cn"`) to `@/Views/Lib/Cn/cn`, remove a bogus `cn` dependency if one appears (`pnpm remove cn`), swap icons to the project set and trim unused exports. Hand-written `role="dialog"`, `role="menu"` or `role="tablist"` markup means a shadcn component is missing. Custom markup is the last resort and still uses semantic tokens (`bg-accent`, `text-muted-foreground`), never raw hex colors or ad hoc pixel values. Check docs with `pnpm dlx shadcn@latest docs <component>`.
- Third-party UI vendored as source lives in `src/Views/Components/Vendor/<Library>/**`: kept as upstream wrote it (restyling allowed, never trimmed) and exempt from Knip, module size, ESLint and the formatter (`knip.json`, `scripts/check-module-size.mjs`, `eslint.config.js`, `dprint.json`, `.prettierignore`). Prefer it over hand-rolled markup.
- Interaction cues: everything clickable shows the pointing hand **and** changes on hover; nothing else does. Build clickable things as `<button>`s or proper roles, never a bare `<div onClick>`. Drags show `grab`/`grabbing`, resize or `crosshair` cursors. See [interaction-cues.md](docs/architecture/interaction-cues.md).
- Dense, informative UI; mode and layout changes are animated with restrained fades and wipes. Desktop feel: no text selection outside inputs and chat, no webview context menu, find bar or print dialog. Alternatives (variants, intensity layers) are child items in the tree, not inspector switches.

## Code style

- Code in any language follows the `typescript-code-rules` skill; another language adds its own idioms on top. One class per file. Reach for maintained, ready-made libraries (TypeScript and Rust) before hand-writing protocol or infrastructure code.
- Code, comments, tests and docs are in American English (color, behavior, license, catalog, canceled). Other languages appear only as data.
- Comments only where critical: a security reason, a compatibility or data-loss invariant, a platform or library trap, a real-time or bit-exactness invariant, a unit. One dry line; never a retelling of the code or of its history.
- Commits carry the author's own git identity and no AI attribution trailers.

## How it works

| Page | Covers |
| --- | --- |
| [app-shell.md](docs/architecture/app-shell.md) | start screen, project window, navigation rail, drawers, welcome tour, tips, hidden features, exit |
| [projects-and-songs.md](docs/architecture/projects-and-songs.md) | `.nodaw` format, songs, `ProjectFileService`, edit lock, recovery, project files |
| [agent-tools.md](docs/architecture/agent-tools.md) | tool set factory, chat/MCP parity, asking the user, turn replay, arguments, batches, revisions |
| [mcp-server.md](docs/architecture/mcp-server.md) | MCP-only tools, project context, protocol boundary, cancellation |
| [assistant-file-access.md](docs/architecture/assistant-file-access.md) | the assistant's file actions, studio tools, path guard and folder grants |
| [credentials.md](docs/architecture/credentials.md) | secure store, OAuth helper boundary, provider registry |
| [persistence.md](docs/architecture/persistence.md) | SQLite migrations and read paths |
| [sound-and-instruments.md](docs/architecture/sound-and-instruments.md) | Sound tab, Clip tab, instrument vocabulary, sound search, ranking and shelves |
| [factory-library.md](docs/architecture/factory-library.md) | built-in presets, role defaults, style cards, drum synth |
| [sound-effects.md](docs/architecture/sound-effects.md) | the sound effect library every project shares |
| [audio-engine.md](docs/architecture/audio-engine.md) | `crates/dsp`, instrument and effect kinds, score language and compiler |
| [realtime-playback.md](docs/architecture/realtime-playback.md) | realtime priority, CPU meter, in-place insert changes, playback quality |
| [render-ahead.md](docs/architecture/render-ahead.md) | heavy tracks prepared in the background |
| [automatic-mix.md](docs/architecture/automatic-mix.md) | automatic mix and master |
| [tonal-targets.md](docs/architecture/tonal-targets.md) | the master's tonal target curves |
| [effect-chains.md](docs/architecture/effect-chains.md) | track, bus and master effect chains, plugin effects |
| [automation.md](docs/architecture/automation.md) | automation lanes and sound-shaping effects |
| [scratch.md](docs/architecture/scratch.md) | scratching and tape stops |
| [six-operator-fm.md](docs/architecture/six-operator-fm.md), [resonator.md](docs/architecture/resonator.md), [modal-voice-and-granular.md](docs/architecture/modal-voice-and-granular.md), [faust.md](docs/architecture/faust.md) | `dx`, `rings`, `elements`/`granular` and Faust DSP |
| [amp-and-cabinet.md](docs/architecture/amp-and-cabinet.md) | NAM captures, cabinet IRs, the gear library |
| [plugin-host.md](docs/architecture/plugin-host.md) | CLAP/VST3 helper, engine integration, presets, library, heavy samplers |
| [plugin-host-packaging.md](docs/architecture/plugin-host-packaging.md) | helper packaging, security and licenses |
| [content-packs.md](docs/architecture/content-packs.md) | content catalog, pack builds, Studio setup, kits, articulations, instrument chains |
| [one-shot-content.md](docs/architecture/one-shot-content.md) | sampled kits and the SFX library |
| [user-libraries.md](docs/architecture/user-libraries.md) | the user's own sample libraries |
| [model-packs.md](docs/architecture/model-packs.md) | model runtimes, perception, SFX generation, audio takes |
| [song-export.md](docs/architecture/song-export.md) | songs export, metadata and covers |
| [interaction-cues.md](docs/architecture/interaction-cues.md) | cursor and hover rules |
| [platforms.md](docs/architecture/platforms.md) | platform modules, cross checks, Windows plugin bridge, webview frame rate |
| [build-and-release.md](docs/architecture/build-and-release.md) | toolchain, dev and build commands, releases, identity |
| [testing.md](docs/architecture/testing.md) | test layout, gates, benchmarks, evals, UI testing |
| [localization.md](docs/architecture/localization.md) | English resources and missing keys |

Guides outside the architecture pages: [windows.md](docs/windows.md), [macos-plugin-gaps.md](docs/macos-plugin-gaps.md), [vst3-compatibility.md](docs/vst3-compatibility.md), [content-publishing.md](docs/content-publishing.md), [release-signing.md](docs/release-signing.md).

## Repository map

> Keep this map current when a top-level module or purpose folder changes.

```text
nodaw/
├─ src/
│  ├─ main.tsx                 # entry — the only place composing Views + Composition
│  ├─ Views/                   # Components (Ui = shadcn, Vendor), Containers, Pages, Hooks, Models, Providers, Layouts, Translations, Lib, Config
│  ├─ Application/             # Ports, Agents, AgentLibrary, Chat, Projects (ProjectFiles, Recovery, AgentResources, Skills, Workspace, Takes), Mcp, McpServer, Providers, Persistence, Content, Audio, Plugins, Gear,
│  │                           # Instruments, Songs, AssistantFiles, Tips, SoundEffects, Preferences, Home, Bootstrap, Security, Diagnostics, Errors, Updates
│  ├─ Domain/                  # Project, Transactions, Music (Score, Theory, Expansion, Takes), Plugins
│  ├─ Infrastructure/          # Ai, Mcp, Native/{Tauri,Mock}
│  ├─ Composition/             # NativeBridgeFactory, NativeRuntimeDetector
│  └─ Shared/                  # Language, Lib
├─ crates/                     # dsp (engine core, faust/ sources → src/faust_gen), dsp-wasm, sfizz-sys, fx-sys, models, plugin-ipc, plugin-host (+ fixtures, fixtures-vst3)
├─ src-tauri/src/              # commands/, playback/, models/, filesystem/, security/, format/, persistence/, render/, render_ahead/, plugin_host/, mcp_server/ (rmcp, protocol only)
├─ vendor/                     # vendored Rust crates with local patches (mi-plaits-dsp, rustysynth; see each NODAW.txt)
├─ tests/                      # Vitest, mirroring src/ + Support/
├─ docs/architecture/          # one page per subsystem; platform and operations guides in docs/
├─ scripts/                    # quality gates, content, benchmarks, notices, release helpers
├─ site/                       # GitHub Pages landing page: www/ is published as is (no build), preview.mjs, NOTES.md
└─ .agents/skills/, .claude/skills/   # project skills, the same set in both
```

Config at the repo root: `Cargo.toml` (workspace), `dprint.json`, `eslint.config.js`, `knip.json`, `components.json`, `vitest.config.ts`, `tsconfig*.json`, `vite.config.ts`. Agent configs: `.mcp.json` and `opencode.json` register the `shadcn`, `tauri-test` and `nodaw` (`http://127.0.0.1:7440/mcp`) MCP servers.
