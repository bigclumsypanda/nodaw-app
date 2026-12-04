# Testing and quality gates

## Layout

- All frontend tests live in the root `tests/` tree, mirroring `src/` (`tests/Application/Chat/Persistence/ProjectChatStore.test.ts` ↔ `src/Application/Chat/Persistence/ProjectChatStore.ts`).
- Shared setup, fakes and cross-cutting regression suites live under `tests/Support/` (alias `@test/*`); source imports from tests use the `@/*` alias.
- Tests are never colocated under `src/**`.

## Vitest projects

- `pnpm test` (Vitest).
- Two projects in `vitest.config.ts`: `tests/**/*.{test,spec}.ts` run in **node**, `tests/**/*.{test,spec}.tsx` run in **jsdom**.
- Shared setup: `tests/Support/setup.ts`.

## No per-file isolation

- Tests run in worker threads **without per-file isolation** (one module graph per worker, about twice as fast).
- Module-level state therefore survives between test files: never rely on a fresh singleton or on data another file left behind — use unique fixture values.
- `pnpm test:isolated` runs fully isolated to rule a leak out.

## Single tests

- Single test file: `pnpm exec vitest run <path>`; single test: add `-t "<name>"`.

## Frontend gate

- Frontend gate: `pnpm check` runs `typecheck`, `lint` and `test` in parallel (`scripts/run-parallel.mjs`):
  - ESLint keeps a content cache in `node_modules/.cache/eslint/` (a type-aware rule in an unchanged file is not re-checked: delete the folder for a cold lint) and Vitest keeps its transformed modules (`fsModuleCache`).
- `pnpm check:all` runs every gate side by side (those three plus knip, format:check, check:architecture, check:rust, check:wasm and check:cross) and prints a duration summary; use it before declaring a task done.

## Rust gate

- Rust gate: `pnpm check:rust` (`scripts/check-rust.mjs`: workspace fmt --check, clippy `-D warnings` in its own `target/clippy` beside the test build, tests through `cargo nextest` (plus the `nodaw-plugin-ipc` doc tests, which nextest skips), one process per test on all cores, cargo at `nice 10` so the frontend gates beside it keep their CPU).
- Tests run in tiers chosen from the working tree's changed paths (`.config/nextest.toml` profiles): `default` leaves out the long renders (about 15 s; TypeScript, app commands, plugin host, formats), `render` adds the engine acceptances that render songs, presets and exports (about 60 s; any change under `crates/dsp`, the native sources, `vendor/`, `src-tauri/src/commands`, the plan fixtures), `full` adds the content acceptances over every installed pack (sampler, effects, chains, content pipeline):
  - `pnpm check:rust:full` (or `NODAW_FULL_TESTS=1`) forces `full`.
- Long renders start first (nextest `priority`) and the render-speed tests run alone:
  - Heavy per-item acceptance loops use `nodaw_dsp::testing::parallel_map` and independent renders inside one test run side by side (the content tuning test renders twelve keys per instrument load and seeks between them, which restarts sfizz's random stream)
  - Workspace root `Cargo.toml` holds `src-tauri`, `crates/dsp`, `crates/dsp-wasm`, `crates/sfizz-sys`, `crates/fx-sys`, `crates/models`, `crates/plugin-ipc`, `crates/plugin-host` and its test plugins `crates/plugin-host/fixtures` (CLAP) and `crates/plugin-host/fixtures-vst3` (VST3)
  - It also runs the wasm-style native-effect stand-in test without native features).
- `pnpm check:wasm` builds the wasm wrapper and fails on any native/wasm sample-stream difference:
  - It builds the wasm module and the native examples at the same time in the `parity` profile (release without LTO, incremental) into `target/wasm-parity` and `target/wasm-parity-native` (or `CARGO_TARGET_DIR`), so it can run in parallel with `check:rust`.
- Rust is pinned in `rust-toolchain.toml` (`1.96.1`); do not track `stable`.

## Formatting

- Formatting: `pnpm format` / `pnpm format:check` runs **dprint** for TypeScript/JavaScript (`.ts`/`.tsx`/`.js`/`.mjs`/…) then **Prettier** for everything else. dprint config is `dprint.json` (Allman declaration braces, same-line control flow, always-braced bodies, 200-column lines):
  - Prettier skips those extensions via `.prettierignore`. dprint's postinstall (binary download) is an approved build script in `pnpm-workspace.yaml`.

## Knip

- Knip (dead files, exports, exported types, dependencies): `pnpm knip`.
- Config `knip.json` ignores `src-tauri/**` and `scripts/write-checksums.mjs`; `ignoreExportsUsedInFile: true` avoids same-file false positives.
- Exit 1 means issues were found (not a crash).
- Run it after adding/removing files, exports or dependencies, and before declaring a task done.

## Coverage

- Coverage: `pnpm test:coverage` (v8; `coverage/` is gitignored).
- Use it to find unreached code that Knip cannot see.

## Type checking and lint

- `pnpm typecheck` (`tsc -b`) and `pnpm lint` (type-aware ESLint, includes `import-x/no-cycle`) must stay green.
- TS is strict with `noUnusedLocals`/`noUnusedParameters`, `noUncheckedIndexedAccess` and `verbatimModuleSyntax` (use `import type`) — an un-exported but unused declaration is a hard error, so deleting an unused export often requires deleting the declaration too.

## Maintainability gates

- Maintainability gates: `pnpm check:module-size` fails on any hand-written production module over ~700 lines (`src/**`, `src-tauri/src/**`) and on any class over **250 lines** (the skill's per-class guideline), unless it has a reasoned entry in `scripts/module-size-allowlist.json` (`entries` for modules, `classEntries` for classes).
- The module baseline was 400 until the house style switched to Allman braces + blank-line-separated blocks, which adds roughly half again to a cohesive module's line count.
- `pnpm check:architecture` adds a check that no `utils`/`helpers`/`common`/`misc`/`services` catch-all directory or file has reappeared.

## Gates outside pnpm check

- Knip, `format:check` and the maintainability gates are intentionally **not** part of `pnpm check`; invoke them explicitly or through `pnpm check:all`.

## Sound-quality benchmark and agent eval

- Sound-quality benchmark: `pnpm bench:sound --label <name> [--only <song,…>] [--sources <dir>] [--content <dir>]` compiles the hand-written reference songs (`tests/Support/ReferenceSongs/*.nds`) against the installed content packs, renders each in a fresh `reference_render` process, all cores at once by default (`--jobs <n>`; use `--jobs 1` for render-speed numbers) (crates/dsp example, export factories and `OfflineRenderOptions::SONG_EXPORT`, no export loudness calibration — what playback and the song export produce; the automatic mix's stems are measured first by the `stem_measure` example and the songs compile again with them) and writes 24-bit WAVs, `run.json` (commit, scores, seeds, pack hashes, engine config, prompt size), `report.md` (LUFS, true peak, loudness range, crest, stereo correlation, band energies, render speed, sha256) and a listening page to `reference-runs/<label>/`.
- Runs are gitignored, live outside `target/` and are immutable: an existing label is refused.
- `pnpm bench:sound --compare <A> <B>` prints the per-song delta table with the comparison mode ((a) same events, new sound / (b) new performance) and a null test, and writes a level-matched A/B page with blind X/Y labels to `reference-runs/compare/<A>--<B>/`.
- A missing pack fails the run with its id; nothing is substituted.
- Metrics flag regressions; a listener's ear decides.
- The agent request set lives in the eval harness (`NODAW_EVAL_SCENARIOS=requests`, model B for the hand-over via `NODAW_EVAL_*_B`); `NODAW_EVAL_SCORES_DIR=<dir>` saves the scores so `--sources <dir>` renders what the agent wrote.
- The eval never limits a model (no `max_tokens`, no step cap unless `NODAW_EVAL_STEPS` is set for debugging); endpoint, model, token, `NODAW_EVAL_REASONING` and `NODAW_EVAL_SESSION_HEADER` may live in the gitignored `.env.eval`.
- Independent scenario chains run in parallel (`NODAW_EVAL_PARALLEL`, default 8; 1 for a one-slot local server).

## Driving the running app (Tauri UI testing)

- `mcp-server-tauri` (https://github.com/hypothesi/mcp-server-tauri) is an MCP server that drives a running NoDAW Tauri window for automated UI testing — screenshots, DOM/accessibility snapshots, clicks/typing, console logs, and Tauri IPC inspection.
- It is wired into opencode as the `tauri-test` local server in the repo `opencode.json` (`npx @hypothesi/tauri-mcp-server`, stdio transport).
- To use it, start the app with `pnpm dev`, then call `driver_session` to connect to the running window before using the `webview_*` tools.
- The server reaches the app over WebSocket (default `localhost:9223`) through the `tauri-plugin-mcp-bridge` crate, which `src-tauri/src/lib.rs` registers for debug builds.
- Verify UI work in the running app this way rather than relying on component tests alone.
