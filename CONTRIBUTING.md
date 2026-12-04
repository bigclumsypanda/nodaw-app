# Contributing to NoDAW

Bug reports, ideas and pull requests are welcome. This page covers setup, what a change must pass and how it is reviewed.

## Before you start

- **Bugs and ideas:** open an issue with the matching template. Search first; a thumbs-up on an existing issue helps more than a duplicate.
- **Larger changes** (a new tool for the assistant, a new engine voice or effect, a format change): open an issue first and describe the plan.
- **Security issues:** never in public, see [SECURITY.md](SECURITY.md).

## Setup

You need Node `>=22.13.0`, [pnpm](https://pnpm.io) 12.9.1 (never `npm` or `yarn`), the Rust toolchain pinned in [`rust-toolchain.toml`](rust-toolchain.toml), the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/), CMake and a C++20 compiler (the sampler and several effects are C++), and [cargo-nextest](https://nexte.st) for the Rust tests. Platform notes: [`docs/windows.md`](docs/windows.md), [`docs/macos-plugin-gaps.md`](docs/macos-plugin-gaps.md).

```bash
corepack enable
pnpm install
pnpm dev        # the desktop app (builds the plugin host and fetches the model runtimes first)
pnpm dev:web    # the interface in a browser with a mock native layer and the wasm engine
```

Instruments, sample libraries and AI models are not in the repository. Install them from the app's **Studio setup** page, or for development with `pnpm content:fetch --install`.

## Where things are

- [`AGENTS.md`](AGENTS.md) holds the project's rules: architecture boundaries, code style and the traps that are easy to fall into. It is written for people and AI coding agents alike; read it before your first change.
- [`docs/architecture/`](docs/architecture/) explains each subsystem.
- `src/` is the TypeScript app in layers (`Views → Application → Domain → Shared`, enforced by ESLint), `src-tauri/` the Rust side, `crates/` the audio engine, plugin host and model runtimes, `tests/` the frontend tests mirroring `src/`.

## Quality gates

A change is ready when all of these pass locally:

```bash
pnpm check               # typecheck, lint, tests
pnpm check:rust          # cargo fmt --check, clippy -D warnings, cargo nextest
pnpm check:wasm          # native and wasm engines produce the same samples
pnpm knip                # no dead files, exports or dependencies
pnpm format:check        # dprint for TS/JS, Prettier for the rest
pnpm check:architecture  # module/class size, file organization, skill folders in sync
```

`pnpm check:all` runs them side by side.

- Never run `cargo` while `pnpm dev` is rebuilding.
- Tests go in `tests/`, mirroring the path of the code under `src/`.
- Every user-facing string goes through i18next (`src/Views/Translations`).
- Projects, settings and chats written by released versions must keep working: migrations are append-only.
- The audio engine must not allocate or lock on the audio thread, and native and wasm output must stay bit-identical.

## Pull requests

- One topic per pull request; keep unrelated refactors out.
- The title says what changes, as a plain statement ("A track's effects keep their order when the song is duplicated").
- Describe how you tested it and on which system; add a screenshot or a short recording for UI changes, and say what you listened to for sound changes.
- By contributing you agree that your contribution is licensed under the [MIT License](LICENSE.txt).

## AI coding agents

Contributions made with AI coding agents are welcome. The repository is set up for them: `AGENTS.md` (read by Codex, Copilot, opencode and others; `CLAUDE.md` imports it for Claude Code) and project skills in `.agents/skills` and `.claude/skills`. You stay responsible for every line: read and run what the agent wrote before opening the pull request.
