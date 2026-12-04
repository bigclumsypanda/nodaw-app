<p align="center">
  <img src="logo.png" alt="NoDAW" width="112" height="112">
</p>

<h1 align="center">NoDAW</h1>

<p align="center">
  Make music and sound effects by describing them.<br>
  Free and open source for Windows, macOS and Linux.
</p>

<p align="center">
  <a href="https://github.com/bigclumsypanda/nodaw-app/releases/latest"><strong>Download</strong></a>
  ·
  <a href="https://github.com/bigclumsypanda/nodaw-app/issues">Report a problem</a>
  ·
  <a href="CONTRIBUTING.md">Contribute</a>
  ·
  <a href="#support">Support</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/tour/board-dark.webp">
    <img src="public/tour/board-light.webp" alt="A song in NoDAW: sections, tracks and their sounds" width="860">
  </picture>
</p>

## What it is

NoDAW is an AI-first workstation for instrumental music and sound effects, not a conventional DAW with AI bolted on. You work with sections, tracks, sounds, effects and a chat; the assistant edits the song through a compact set of tools over a text score, and a purpose-built audio engine turns it into finished audio.

- **Ask for a song.** Say "a calm lo-fi loop in F minor" and get sections, tracks and sounds you can change.
- **Change anything by hand.** Notes, drums, sounds, effects, automation and the mix are all editable, and every step can be undone.
- **Make sound effects.** Describe a sound and keep its variations in your own library.
- **Get a studio sound.** Recorded instruments, amp and cabinet models, automatic mixing and mastering are built in.
- **Bring your own sounds.** Load your CLAP and VST3® plugins, SFZ, SoundFont and Decent Sampler libraries, and amp captures.
- **Choose your AI.** Use an online AI service, a subscription you already have, or a model running on your own computer.
- **Use it from other tools.** The MCP server lets Claude Code, Codex and other MCP clients work on your songs.
- **Keep your work.** Projects are single `.nodaw` files on your computer.

## Download

| System                            | File                                  |
| --------------------------------- | ------------------------------------- |
| Windows 10 / 11                   | `NoDAW_<version>_Beta_x64-setup.exe`  |
| macOS 14 or newer (Apple Silicon) | `NoDAW_<version>_Beta_aarch64.dmg`    |
| Linux, any distribution           | `NoDAW_<version>_Beta_amd64.AppImage` |
| Ubuntu 22.04 or newer, Debian 12  | `NoDAW_<version>_Beta_amd64.deb`      |
| Fedora                            | `NoDAW_<version>_Beta_x86_64.rpm`     |

When you first start NoDAW, **Studio setup** offers instruments, sounds and optional AI models to download. Pick what you like; you can come back to it any time.

## First launch

NoDAW is free, and its installers are not signed with paid certificates. Your system asks once whether to trust it.

- **Windows:** if SmartScreen says "Windows protected your PC", click **More info → Run anyway**.
- **macOS:** drag NoDAW into **Applications** and open it. If macOS cannot verify the developer, open **System Settings → Privacy & Security** and click **Open Anyway**. If it says the app "is damaged", run this once in Terminal:
  ```bash
  xattr -dr com.apple.quarantine /Applications/NoDAW.app
  ```
- **Linux:** run `sudo apt install ./NoDAW_*_amd64.deb` or `sudo dnf install ./NoDAW_*_x86_64.rpm`, or make the AppImage executable and start it.

Every release includes `SHA256SUMS` to verify a download. NoDAW updates itself: it checks new versions against its signing key and asks you before it restarts.

## Getting started

1. Create a project on the start screen.
2. Connect an AI under **AI providers**.
3. Tell the assistant what you want to hear, press play, and shape the result.

Projects, chats and settings stay on your computer. Requests go only to the AI provider you configure.

## Build from source

You need Node `>=22.13.0`, pnpm 12.9.1, the Rust toolchain pinned in [`rust-toolchain.toml`](rust-toolchain.toml), the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/), CMake and a C++20 compiler.

```bash
corepack enable
pnpm install
pnpm dev        # desktop app (Tauri + Rust + Vite)
pnpm dev:web    # browser only, with a mock native layer and the wasm engine
pnpm build      # installers for the current system
```

Instruments, sample libraries and AI models are not part of the repository: install them from **Studio setup** in the app, or with `pnpm content:fetch --install`. The rules of the codebase are in [`AGENTS.md`](AGENTS.md), and each subsystem is described in [`docs/architecture/`](docs/architecture/).

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md). For bugs, the **Error log** under **About** collects details that help a lot.

## Support

NoDAW is built by one developer. If you enjoy it, you can support its development:

- [Tipeee](https://en.tipeee.com/andriiplaksin/): one-time or monthly tips
- [Ko-fi](https://ko-fi.com/skystm): buy me a coffee, no account needed
- [Patreon](https://www.patreon.com/cw/SkySTM): monthly support and development updates

## License

NoDAW is released under the [MIT License](LICENSE.txt). The music and sounds you make with it are yours. Licenses of the open-source components it uses are listed in [`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt) and in the app under **About**; vendored sources under `crates/*/vendor/` and `vendor/` keep their own licenses.

The MIT License covers the code. It does not cover:

- the NoDAW name and logo: a fork or redistribution that changes the app should use its own name and logo;
- the VST Compatible logo (`public/legal/vst-compatible.png`), a trademark of Steinberg Media Technologies GmbH used under Steinberg's VST Usage Guidelines (see [`PLUGINS_AND_LICENSES.txt`](PLUGINS_AND_LICENSES.txt));
- the instruments, sample libraries, amp captures and AI models NoDAW downloads: each comes under its own license, shown before you install it.

Copyright © 2026 Andrii Plaksin.
