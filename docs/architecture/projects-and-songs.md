# Projects and songs

The `.nodaw` file, its songs, the open project's service, the edit lock and the project's files. Audio takes in songs: [model-packs.md](model-packs.md).

## The project file

- A project holds one or more songs (1 project = many songs).
- `.nodaw` v3 is a bounded ZIP: `manifest.json`, one `songs/<id>.nds` score per song, and the shared assets (`sounds/`, `samples/`, `pinned/`, `plugins/`, `plugin-states/`, `frozen/`, `files/`).
- The manifest declares `{ format: { id: "nodaw/project", version: 3 }, project: { id, name, createdAt, updatedAt }, songs: [{ id, name, createdAt, updatedAt, frozen?, metadata? }], engine?, dependencies?, pinned?, plugins?, files?, settings?, agentConfiguration, metadata? }` (`ProjectFileSerializer`, `SongManifestCodec`; native `format/project/manifest.rs`, `open.rs`).
- Song ids are `s<n>` (`SONG_ID_PATTERN`, one past the highest in use), names are unique per project; every declared song has exactly one score and none exceeds the score limit.
- Per song: score and the freezes of its plugin tracks:
  - Per project: sounds, samples, plugin sounds, the content and plugin locks (the union over every song, `ProjectContentLocks`/`ProjectPluginLocks` through the shared `ScoreParseMemo`) and the agent configuration (its instructions and which shared skills and MCP servers are on).
- Formats before v3 are not read (none was released); v3 is the first released format.
- Skills and remote MCP servers live in the agent library every project shares (`AgentLibrary`, SQLite `agent_library`, `src/Application/AgentLibrary`; managed from Home → Agent and from a project's Agent page through the same sections with a `scope`):
  - A project's `agentConfiguration` holds its instructions, the skills switch, `interactions` (the chat assistant's ways of asking the user; absent: both on) and `skillChoices`/`mcpChoices` (library id + name/key + on, `ProjectAgentChoices`; no choice = the entry's library default, `ProjectSkillChoiceRepository`/`ProjectMcpChoiceRepository`), and a file that still carries its own `skills`/`mcpServers` hands them to the library on open (`carried`, `useAgentLibrary`).
- Optional agent configuration defaults to empty guidance and no choices.
- Portable MCP settings contain secret references, never credentials.
- Unknown fields, invalid identities, unsafe names, duplicates, oversized payloads and unsupported versions are rejected.

## Format versions

- `.nodaw` files keep sequential in-memory format migrations: a file of a released format version opens in every later build.

## The open project, songs and the edit lock

- `ProjectFileService` owns the open project, its active song, metadata Undo/Redo, serialized fingerprint-checked canonical saves, revision-driven autosave and crash recovery.
- The active song (`currentSong`/`activeSong`/`activateSong`) is session state: switching is no edit, never dirties the file and is no Undo step; an open continues on the song changed last; Undo/Redo move to the song their step touched (`ProjectSongFocus`).
- `scores` (`ProjectScoreDocument`) transacts on the active song; `songs` (`ProjectSongService`, pure edits in `Domain/Project/Models/ProjectSongEdits`) creates, duplicates (the new song becomes active), renames, reorders and deletes songs, each one Undo step (deleting runs at once, the last song cannot be deleted).
- Only one song is loaded in the engine: switching stops and rewinds playback and replaces the plan; the Songs page plays a song by activating it.
- The edit lock (`ProjectEditLock`, `editLock`) pauses the user's edits while the song plays (`useSongPlaybackLock`; auditions of a choice — a sound tried in the picker, a variant chip — do not count) or an agent turn runs (`EditLockingAgentRunner`; an MCP client's edits hold it while they come in a row and 10 s after, `McpServerEditLockHold`; calls that only read hold nothing): only the track faders, mute/solo, transport, selection and viewing stay live, Undo/Redo and song management wait, and during a turn the active song stays:
  - Editing controls read it through `useEditLock` (`Views/Providers/EditLock`) and the transport shows why (`EditLockChip`).
- Work that awaits the native side stamps the project and the active song (`ProjectStampGuard`).
- The agent's tools (chat and MCP alike) wait for the studio to be ready for the active song (`StudioReadiness` on the playback session, fed by the song workspace's loads, the plugin starts and the opening's prepared tracks; `StudioReadinessGate` in `AgentToolSetFactory`): edits wait up to 20 s and then play the opening's tracks live or answer that NoDAW is still loading (nothing changed), renders wait up to 25 s and run, `songs` create/duplicate/switch return once the song is loaded, and the turn context and `get_project_context` say what the studio still does.
- New/Open/Save As preserve stable project identity; new projects receive a new ID.
- Recovery never automatically overwrites a canonical file: Restore opens an unsaved project requiring Save As.
- The project index is derived and can degrade without blocking file opening.

## Project files (the agent's workspace)

- Project files (the agent's workspace): pictures and documents an LLM reads over the API — PNG, JPEG, GIF, WebP, PDF, TXT, Markdown, CSV, TSV, JSON, YAML, XML — and audio takes (MP3, WAV, FLAC, Ogg Vorbis; `WORKSPACE_FILE_TYPES`, mirrored in `src-tauri/src/format/workspace_files.rs`; the type is checked by content, not by name), at most 128 files, 32 MiB each (64 MiB for a take) and 512 MiB together, no folders.
- A take's analysis travels in the container as `files/<sha256>.analysis.json` (manifest `files[].analysis = { version }`, set by the save).
- The manifest lists them as `files: [{ id: f<n>, name, type, size, sha256, addedAt }]` (names unique, keeping their type's extension; the same bytes are one file) and the container holds `files/<sha256>.<ext>` (hash and type verified on open; a declared file may be absent).
- Bytes never cross IPC on save: `workspace_files.import`/`pick` put them in the native content-addressed store `<app data>/workspace-files` (`WorkspaceFileStore`, unused copies pruned after 60 days), a save embeds them from there (or from the previous container) and an open puts them back:
  - Recovery snapshots carry only the manifest.
- `WorkspaceFileService` (add/rename/remove, one Undo step per batch, `WorkspaceFileEdits`) and `WorkspaceFileReader` (`Application/Projects/Workspace`) serve the Files section of the rail (`Containers/Files`: a grid with thumbnails in the work area, mounted on its first visit and kept; drop or Add files, preview, mention into the chat, rename, save a copy, delete with Undo), the chat and the agent.
- Every chat attachment also becomes a project file (`ProjectChatAttachmentAdapter` → `WorkspaceFileSink`):
  - Files dropped from the operating system go through Tauri's native drop handler (never into the webview, which would open the file in place of the app): Rust remembers the paths of the window's last drop (`DroppedPaths`, `WindowEvent::DragDrop`) and `workspace_files.import_dropped` imports only those, `useFileDrops` routes a drop by position to the element marked `data-file-drop` (`files` → project files, `chat` → composer attachments) and lights it while dragging, and `useFileDropGuard` accepts a drag only over those targets (on Linux the webview's answer decides whether the drop happens at all).
- The `navigation-guard` plugin (`src-tauri/src/navigation.rs`) refuses any navigation away from the app's own pages.
- The agent reads a file with the shared tool `read_project_file` (`name`, `part`; a picture as a bounded image block, a document as text in parts of 20 000 characters, PDFs through pdf.js, an audio take as its card and then each section's details, waiting for its analysis with the turn's signal) in chat and MCP alike:
  - The turn context lists the files (`TurnContextBuilder`, up to 40; a take with its one-line summary from `WorkspaceFileReader.takeSummaries`).
- Files shows a take's waveform (`workspace_files.peaks`, cached) and analysis state, and its preview plays the mix or one stem (`music_analysis.stem_audio`, Web Audio audition), runs the clean vocal pass, makes a new song of the sketch and puts a stem of a take section on a section of the active song (**Use in song…**; each one Undo step):
  - The Song board draws audio clips across the sections they play with the prepared clip's waveform, fades and gain (the transport's audio tools while an audio track is selected: Move/trim, Slip, Fades, Gain, split at the playhead, repeat, mute; **Add track** offers an empty instrument track of a role, which opens the Sound tab on it, or an audio track, and audio files dropped on the board make tracks, `SongAddTrack`, `AudioTrackPlacer`) and the Clip drawer edits them (`AudioClipPanel`, through the `TakeClips` provider) and a mention `:file[name]{name=f1}` reaches the model as `@file:<name>`.
- Chat adds no tools of its own beyond those ways of asking.
- A chat turn goes on from the turns before it: each turn that ended normally is saved as the model saw it (`PiTurnReplay` on `agent_end`: the sent prompt with its turn context, the replies with their tool calls and the tool results, pictures as a note; `AgentTurnReplay` in the assistant envelope) and replayed whole on later turns (`PiTurnReplaySelection`: the newest within about a third of the model's context window, 16k–150k tokens, older ones as their words and turn record, let go in steps of half the budget so the cached prefix holds between steps), so the agent does not read the song again:
  - The turn context names the active song's revision and the agent reads it only when this conversation has not read that revision.
- The context meter shows the chat's largest reading (`ChatContextPeak`), and opening a project continues its latest chat (`ProjectChatRuntimeBridge`).
- Keep image results supported by the shared `ToolResultContentBuilder` and argument normalization shared through `PiToolArgumentNormalizer`.

## Internal diagrams

- The native `analysis.render_internal_image` command accepts only bounded app-generated diagrams and returns PNG.
- Its rasterizer has no document semantics, external image resolver or system font loading.
- It is reserved for the future audio analysis/feedback surface and is not an agent or MCP tool.
