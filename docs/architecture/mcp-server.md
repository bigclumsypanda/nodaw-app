# MCP server

MCP mode serves the shared tool set ([agent-tools.md](agent-tools.md)) to external clients on port 7440 (server name `nodaw`).

## MCP-only tools and context

- MCP alone adds `get_project_context`, which returns project identity plus the same project guidance and skill catalog included in the chat prompt (`PiPromptBuilder.projectSections`, `TurnContextBuilder`) and one line on where the project is kept (`McpProjectFileLine`: its file, saved or being saved, the last write of this session — never a prompt to save).
- Skills travel as a catalog (name and description); `load_skill` and `read_skill_resource` (`PROJECT_SKILL_TOOL_NAMES`, chat and MCP alike, only while the project has skills on) read one on demand.
- Keep these paths aligned when prompts or context change.
- MCP also gets the music tool `export`, which renders a section or the song back to the caller (`MCP_MUSIC_TOOL_NAMES`, `AgentToolSetFactory.createForMcp`, same context as the shared tools): in chat the user exports through the app's own Export menu.
- `render_sfx` writes SFX variants as WAVs and is shared like `export_songs`: any folder the assistant names (taken like a pick, `export.sfx_variants` `folder`), `<Music>/NoDAW/SFX` by default, no file replaced without `overwrite`, gated and logged by `AssistantFileAccess`:
  - The Effects page's Export WAV still opens a folder picker.
- `export` `mode: "sound"` returns one sound effect (a project or library effect, a variant, a generated clip or a built-in) rendered alone (`SoundEffectExport`), so an MCP client can take single effects.
- `add_project_file` (`MCP_FILE_TOOL_NAMES`) takes a file by its `path` on NoDAW's computer (taken like a pick, `workspace_files.import_path`, gated and logged as an assistant file action; macOS privacy refusals say how to allow NoDAW) or a client's file as an inline `data:` URI (no other scheme, up to 16 MiB, `DataUri`) into the project's files through `WorkspaceFileService` (content check, dedup, one Undo step, bound to the project open when the call started), and `export_to_project` (`MCP_MUSIC_TOOL_NAMES`) renders like `export` but keeps the audio as a project file instead of returning it.
- `new_project` (one empty song, refused over unsaved work, no file until saved), `open_project` and `save_project` (`MCP_PROJECT_TOOL_NAMES`, `ProjectFileActions`) start a project, open a `.nodaw` file from a folder granted to the assistant for reading or writing (refused over unsaved work) and save the project in place or as a file in a folder granted for writing (`project_file.grant_assistant`; never over another file without `overwrite`):
  - A chat belongs to its project, so only MCP gets them.
- The user may disable individual tools; they disappear from `tools/list` and calls are refused.

## Protocol boundary

- Rust `src-tauri/src/mcp_server` is protocol only: the official `rmcp` SDK serves Streamable HTTP and proxies `tools/list` and `tools/call` to the webview.
- A client that gives up on a call (`notifications/cancelled`, a dropped connection, a timeout) makes the bridge emit `cancelCall`, which aborts the call's signal in the webview (`McpServerToolService`; opening another project aborts every call of the old one).
- The server instructions live in a shared cell (`instructions.rs`) that `mcp_server.set_instructions` replaces while the server runs (`McpServerInstructionsSync`: they say when the assistant's file actions are off), and requests are bounded at 24 MiB.
- No tool schemas or agent logic belong in Rust.
- Review parity whenever tools/prompts/context change; `tests/Views/Models/Chat/McpServer/McpServerController.test.ts` checks the shared catalog plus MCP-only tools.
