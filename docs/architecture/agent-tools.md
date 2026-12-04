# Agent tools

One tool set serves the in-app assistant (chat) and external clients through the MCP server ([mcp-server.md](mcp-server.md)).

## One factory, two transports

- The product tool set is assembled in exactly one place: `src/Application/Agents/Tools/AgentToolSetFactory.ts`.
- `PiProjectAgentRunner` and `McpServerToolSetProvider` both build from it and execute through `NoDawToolExecutorFactory`.
- Add music tools to the factory and `AgentToolNames.ts`:
  - Never register a product tool only in chat or only in MCP — except the chat assistant's ways of asking the user (`CHAT_ONLY_TOOL_NAMES`): `ask_question` (a question with up to 3 answers, one recommended, or the user's own words) and `offer_sounds` (per part up to 3 library sounds, each playing a short phrase compiled at the song's tempo by `SoundCandidatePlans`, one picked per part) wait on a panel above the composer an MCP client cannot show.
- `AgentInquiries` (one per app, from `useAgentRuntimes`) holds what the assistant waits on; `AgentInquiryPanel` shows it (`useCandidateAudition` plays a candidate through `PlaybackSession.previewPlan`/`endPreview`) and Stop rejects the wait.
- `create()` binds each only while the project has it on (Agent page → Asking you, `ProjectInteractionsSection`, `agentConfiguration.interactions`, one Undo step per switch) and `PiPromptBuilder.systemPrompt` names only those (`AgentInquiryInstructions.ts`); a switched-off one is neither offered nor mentioned.

## Songs for the agent

- Songs for the agent: every music tool reads and edits only the active song (the song the user sees):
  - `get_song` and `read_track` take an optional `song` (id or name) to read another song without switching
  - The `songs` tool lists, creates, duplicates, switches, renames and deletes songs (create/duplicate/switch make that song active and return its revision)
  - The turn context names the active song and lists the songs by id, marking empty ones (`TurnContextBuilder`, up to 40 by name)
  - In a project with several songs every edit result names the song it changed (`MusicToolSongs.where`) and a stale revision that is another song's says so (`MusicToolSongs.otherSongNote`).
- The eval's `songs` group (`NODAW_EVAL_SCENARIOS=songs`) checks creating, switching and reading across songs.
- Chats stay per project; `@` mentions include the songs.

## Duplicating tracks and live sliders

- `duplicate_tracks` copies tracks with their layers (renamed under the copy), clips, macros, mix, effect chain and automation as one `duplicateTrack` command each (`ScoreTrackDuplicator`, default name `<track>-<n>`):
  - The board's track menu offers the same (Duplicate) and Export track… (the track and its layers soloed through the mixed plan, `export.song`).
- Faders and pan are heard while dragged (`useSliderDraft` previews once per frame, `PlaybackTrackMix.preview` sends `setTrackParams`), the score is written once on release, and every slider stands over a `SliderScale` of its thresholds.

## Arguments and batches

- Arguments are cleaned once for chat and MCP (`PiToolArgumentNormalizer`: snake_case keys, a bare id where an item takes one required key, `set_song`'s form, chords and header as the score's text through `ScoreTextArguments`), keys a closed schema object does not take are named in the result (`ToolInputIgnoredKeys`), and `write_tracks` keeps an existing track's sound unless the entry names one (only a new track gets its role's default).
- Agent batches keep what is valid: `write_tracks`, `edit_track`, `set_mix`, `add_controls` and library `set_sound` commit the items that apply as one Undo step and return the rest under `notApplied` with reasons (`KeepValidScoreBatch`, `NotAppliedReport`; clips the parser refuses or that could not play are left out by their line), macro synonyms such as `mix.space` resolve to known targets (`MacroTargetAliases.ts`), and parallel calls of one turn build on the agent's own revisions (`AgentRevisionChain`):
  - A user edit still makes a read stale, except the user's volume moves (`ScoreVolumeCommands`: faders stay live while the agent works, `ProjectScoreDocument.matches`/`settledRevision`).
- `listen` reports the streaming loudness target as a contract only for a render that covers the song.
- `listen {tracks}` renders those tracks and their layers alone (`ListenSolo` sets `solo` on a copy of the mixed plan, rehashed): the strip, metrics and findings describe the solo, a silent one says so by name, and mix findings (loudness target, tonal target, masking, vocal following) are left out.

## Revisions

- Mutations take `revision` optionally: a call without one is checked against the active song's current score (`MutationInputEnricher`, the executor's `scoreRevision` hook), one with it still refuses a write after another change, and every mutation gets a derived `operationId` (`MutationOperationId`).
- MCP tool annotations come from each definition (`kind` → `readOnlyHint`, `hints.destructive`/`hints.openWorld`), never from the tool's name.

## Macros on every track

- The agent declares user-facing controls (macros) by default on every track it writes — the prompt and tool schemas are responsible for that.

## Tool descriptions

- Agent tool descriptions are short and say plainly what the tool is and when to use it.
