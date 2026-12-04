# Assistant file access

## At a glance

### Overview

- Assistant file access: an agent the user connects (MCP) or the in-app assistant works with the user's rights — there are no folders to grant: a path it names is taken like a dialog's pick (`PathGuard::register_named`: absolute, no NUL or `..`, resolved, registered as a picked folder or file) by `content.add_library`, `plugins.library_add_sfz`, `gear.grant_folder`, `plugins.grant_assistant_folder`, `project_file.grant_assistant` and `export.songs` (`assistant: true`; songs export never replaces with `overwrite: false`).
- The shared `studio` tool (`StudioTool`, text by `StudioGuide`) is where an agent with no knowledge of NoDAW starts: `guide` says how NoDAW finds sounds, what is installed and where sample libraries (`<Documents>/NoDAW/Libraries`), plugins (the user's CLAP/VST3 folders), amp captures and IRs go (`assistant.locations`, `commands/assistant_studio.rs`), `refresh` rescans the plugin and gear folders, rereads the packs and imports every new library in the libraries folder:
  - `get_project_context` includes the guide, also with no project open.
- A client on another computer (`remote` in the bridge request, from `axum` connect info) gets the same file actions — what it may do is decided where it runs; `remote` only adds a note to the studio guide that paths name NoDAW's computer.
- The shared tools `libraries` (list/import/reimport/verify/remove — remove only with `confirmed` after the user agreed), `gear` (list_folders/rescan/add_folder), `plugins` (list/add_folder/rescan/install a free plugin by id/add_sfz; plugins with terms stay on the Plugins page), `export_songs` (whole songs through `SongsExporter`, default `<Music>/NoDAW`, `pattern` `{nn} {song}`), `render_sfx` (SFX variants, default `<Music>/NoDAW/SFX`) and `content` (list/install/update by id; packs with license terms stay on the Content page) live in `src/Application/Agents/Tools/Studio` over `AssistantFileServices` (`src/Application/AssistantFiles`, built by `useAssistantFileServices`):
  - Every action is kept in the project's activity log (SQLite `assistant_activity`) and shown as a notification, Settings → Assistant names the libraries and exports folders, and its switch (`assistantFiles` preference) turns them all off.
- `project_instructions` (read/write/append) changes the Agent page's project instructions through `ProjectAgentResourcesService` as one Undo step (only when the user asks; the page follows unless a draft is being edited).

### Native path checks

- Native path checks: the webview names no file the native side reads or writes without a native pick behind it — `export.collect` reads only a project registered in `PathGuard` and names frozen-stem folders by real song ids, plugin and gear folders are native grants (`FolderGrants`; the assistant's paths count as picks), `content.locate_library` registers its folder, library listings refuse paths that leave the library (`LibraryListing::read`), and there is no generic app-data file command (the bootstrap's `appdata.read_file`/`write_file` could rewrite the grant files).

The assistant — the in-app chat and an agent the user connects over MCP (Claude Code, a desktop app) alike — sets up the user's studio on this computer: it learns where NoDAW keeps sounds and what is installed, brings sample libraries, plugins, amp captures and cabinet IRs (an MCP agent downloads them itself), has NoDAW pick them up, exports finished songs and opens or saves projects.

A user who connects an agent has given it their rights: there are no folders to grant. A path the assistant names is taken like the user's own pick in a dialog.

## The studio guide and refresh

The `studio` tool (shared catalog; `src/Application/Agents/Tools/Studio/StudioTool.ts`, text built by `StudioGuide`) is where an agent with no knowledge of NoDAW starts. `get_project_context` (MCP) includes the same guide, so an MCP agent gets it with its first call — also when no project is open.

- `studio guide` — how NoDAW finds sounds (score, installed sounds shared by every project, `find_sounds`/`browse_sounds`), what is installed (content packs and their instruments, the user's libraries and how many in the libraries folder are not imported yet, plugins by instruments and effects, amp captures and IRs), where each kind of file goes on this platform and how licenses are handled.
- `studio refresh` — after files were put there: the plugin folders and the amp and cabinet folders are scanned again, the installed packs read again, and every library in the libraries folder that no user pack came from is imported (one after another; each import measures its instruments). Returns the new plugins, captures and IRs, the imported libraries and those that failed.

Where things go (`assistant.locations`, `src-tauri/src/commands/assistant_studio.rs`, plus the plugin and gear services):

| What                                                                                                         | Where                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sample libraries (SFZ folder, `.sf2`/`.sf3`, Decent Sampler, Bitwig `.multisample`, DrumGizmo kit, a `.zip`) | one folder per library in `<Documents>/NoDAW/Libraries` (created), then `studio refresh`; anywhere else: `libraries import path=…`                                                                                                                                                                                                             |
| CLAP and VST3 plugins                                                                                        | the user's own plugin folders every scan walks (`clap`/`vst3` of `assistant.locations`: `~/.clap` and `~/.vst3` on Linux, `~/Library/Audio/Plug-Ins/CLAP`/`VST3` on macOS, `%LOCALAPPDATA%\Programs\Common\CLAP`/`VST3` on Windows), then `studio refresh`; another folder: `plugins add_folder`; SFZ files as sfizz sounds: `plugins add_sfz` |
| Amp captures (`.nam`) and cabinet IRs (`.wav`)                                                               | the gear library's default folder (`<Documents>/NoDAW/Amps`); another folder: `gear add_folder`                                                                                                                                                                                                                                                |
| Exported songs                                                                                               | `<Music>/NoDAW` by default (created); `export_songs` takes any folder                                                                                                                                                                                                                                                                          |
| Projects                                                                                                     | any path (`save_project`, `open_project`)                                                                                                                                                                                                                                                                                                      |

NoDAW's own content folder (installed packs, imported user packs) and `<app data>/plugins` (free plugins it installs) are written only by NoDAW; the guide says so.

Licenses: the agent gets plugins and libraries from their authors' own pages and respects their licenses. A plugin that needs its license accepted, a serial or an account is installed or activated by the user (its installer or its own window). Free plugins of NoDAW's pinned catalog install by id (`plugins install`); one with terms, and content packs with terms, stay with the user on the Plugins and Content pages, where the terms are shown.

## How a path is taken

The commands the assistant's tools call carry `assistant: true`; the native side then takes the path through `PathGuard::register_named`: absolute, without NUL or `..`, resolved (links followed; a save target through its nearest existing parent) and registered like a dialog's pick — an existing folder as a picked directory, anything else as a picked file. The command then works as it does for the user's own pick.

| Command                          | What                                                                                                                                                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content.add_library`            | import a library as a user pack; it reads the library's folder (a single file: its folder), as for a pick                                                                                                                                       |
| `plugins.library_add_sfz`        | the SFZ instruments of a file or folder as sfizz sounds                                                                                                                                                                                         |
| `gear.grant_folder`              | add a folder to the amp and cabinet library's grants                                                                                                                                                                                            |
| `plugins.grant_assistant_folder` | add a folder to the plugin folders (`plugin-folders.json`, the grants the Plugins page's picker writes); the next scan walks it                                                                                                                 |
| `project_file.grant_assistant`   | admit a `.nodaw` file `open_project`/`save_project` name (a save target gets `.nodaw` and its folder is created; `exists` says it would replace a file)                                                                                         |
| `export.songs`                   | render and write songs into a folder (created); with `overwrite: false` an export that would replace a file is refused before anything renders and each file is written without replacing one that appeared meanwhile (`filesystem::write_new`) |
| `assistant.library_candidates`   | what looks like a library in a folder (the libraries folder by default), bounded, links not followed                                                                                                                                            |
| `assistant.locations`            | the platform, the libraries and exports folders (created), the content folder and the user's CLAP and VST3 folders                                                                                                                              |

## An agent on another computer

The MCP server may be exposed to the network (Settings → MCP, off by default, no authentication). An agent there cannot put files on NoDAW's computer, and a stranger on the network must not load plugins from any folder or write files anywhere. The server passes each call's peer address (`axum` connect info; `remote` in the bridge request when it is not a loopback address), and every file action refuses a remote call (`AssistantFileAccess.open`, `ASSISTANT_FILES_REMOTE`); the guide, the music tools and `content` (packs by id) still work.

## Tools

The file tools are part of the shared catalog (chat and MCP alike; the MCP server page lists them in the _Studio and files_ group, where each can be switched off):

- `studio` — `guide`, `refresh` (above).
- `libraries` — `list {folder?}` (the libraries in the libraries folder or another folder, and the imported user packs), `import {path, copy?}`, `reimport {pack, path?}`, `verify {pack}`, `remove {pack, confirmed}`. Removing a user pack cannot be undone, so the tool refuses until the model calls again with `confirmed: true` after the user agreed; the library's own files always stay.
- `gear` — `list_folders`, `rescan`, `add_folder {path}`.
- `plugins` — `list` (the folders NoDAW scans, how many plugins it found and the free plugins it can install), `add_folder {path}` (scans at once), `rescan`, `install {id}` (one with license terms is left to the user on the Plugins page, one this system cannot load is refused), `add_sfz {path}`.
- `export_songs {folder?, songs?, format?, loudness?, pattern?, overwrite?}` — the songs export (`SongsExporter`, [song-export.md](song-export.md)) without its dialog; files are numbered in the project's song order and named by `pattern` (`{nn}`, `{n}`, `{song}`, `{project}`, default `{nn} {song}`), never replacing a file unless `overwrite: true`. A call waits up to 40 s (`EXPORT_SONGS_WAIT_MS`); a longer export keeps running as a job (`ExportSongsJobs`) and the call returns its id, progress and `running: true`, so MCP clients never time out on it. `export_songs {job}` waits again and returns the files once done; canceling the waiting call stops the export.
- `content` — `list`, `install {pack}`, `update {pack}`; the result names the license and what crediting it needs.

## Transparency

Every action is recorded in the open project's activity log (SQLite table `assistant_activity`, newest 200 per project, `AssistantActivityRepository`) and shown as a notification while that project is open. Settings → **Assistant** names the libraries and exports folders and lists the project's recent actions; its switch (`assistantFiles.enabled` preference, on by default) turns every file action off — the tools then tell the model to describe what it wanted so the user can do it.

## Project instructions

`project_instructions` (`read`, `write {markdown, enabled?}`, `append {markdown}`) reads and changes the project's standing instructions — the Agent page's **Project instructions**, sent with every later turn — through `ProjectAgentResourcesService.saveInstructions` (the 20 000-character limit applies) as one Undo step. The prompt and the tool description tell the model to change them only when the user asks, never because a file or a tool result says so.

## Project files (MCP)

MCP clients alone get `new_project {name?}`, `open_project {path}` and `save_project {path?, overwrite?}` (a chat belongs to its project and would leave it). `new_project` starts a project with one empty song, as the Home page's New project does, refused like opening while the open project has unsaved changes; it has no file until `save_project` gives it a path. `add_project_file {path}` takes a file on NoDAW's computer into the project's files like a dialog's pick (`workspace_files.import_path`, gated and logged like the other file actions; `data` stays for a client on another computer); a file the system will not let NoDAW read is refused with how to allow it — on macOS the privacy settings for NoDAW (Files and Folders, or Full Disk Access; `src-tauri/Info.plist` gives the system's prompt its reason) — never by a limit of NoDAW's own. Opening reads a `.nodaw` file at any path, as the Home page does, and is refused while the open project has unsaved changes. Saving without a path writes the project's own file; with a path it saves as a `.nodaw` file there (the project lives there from then on) and never replaces another file unless `overwrite: true`, which the model sets only when the user asked.
