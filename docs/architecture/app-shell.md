# App shell

The window, its two modes, navigation, the welcome tour, tips and what happens on exit. The Sound, Clip and Effects tabs are described in [sound-and-instruments.md](sound-and-instruments.md) and [effect-chains.md](effect-chains.md).

## Retained platform

- The retained platform is Tauri, the browser Pi agent runtime, providers and Stronghold credentials, assistant-ui chat, remote MCP connections, local MCP mode, persistence, updates and quality gates.
- Keep NoDAW identity separate: `app.nodaw.desktop`, its own keyring service/account, `nodaw.db`, MCP server `nodaw` on port 7440, `.nodaw` association, updater key and release repository.

## Start screen, project window and welcome tour

- The window has two modes.
- Without a project it shows the start screen (`HomeWorkspace`): the same navigation rail with Projects (Home: new project and open file in the header, a studio row of tiles — assistant model, skills, MCP servers, the local MCP server, sound packs, plugins — each opening its page, unsaved work, recent projects with their songs) and Agent (`AgentLibraryPage`, the agent library) on top and the platform pages below:
  - Those pages are one component for both modes (`AppGlobalPage`).
- Opening a project covers the whole window (`ProjectOpeningOverlay`, `useProjectOpening`) while its file is read and until its first song is loaded into the engine, where its plugins start (`PlaybackSession.preparation`, `PlaybackPreparation`; it shows how many of the plan's plugins play and which still start, from the plugin host's `starting` events: launching, restoring its sound, ready — `PlanPluginNodes`, `useOpeningProgress`), and a song switch whose load takes a while shows it with the song's name over the work area only (title bar and navigation rail stay usable).
- With a project open, the title bar carries the project name with its file menu (incl. Close project), the active song with the song switcher (every song, new/duplicate/rename/delete, All songs; Ctrl+PgUp/PgDn step through the songs), save state, Undo/Redo/Save and the assistant toggle:
  - A left navigation rail switches only the work area — Songs (the project's track list: play any song, facts, form, tracks, reorder, details), Song (transport and board of the active song), Files (the project's pictures and documents for the agent), Effects (the user's sound effect library, below), Agent (project instructions/skills/MCP), AI providers, MCP server, Studio setup, Content (installed and downloadable packs), Plugins and Settings — while the assistant chat stays docked on the right and the contextual drawer (Clip/Sound/Effects/Inspector/Mix) plus the status bar span the full width below.
- The welcome tour (`WelcomeTourProvider` around the shell; `WelcomeTourDialog` fills the window under the title bar and switches one step at a time, each building itself up on the delays of `WelcomeTourMotionConfig.ts`; steps in `WelcomeTourConfig.ts`) opens by itself once per `WELCOME_TOUR_VERSION` (preference `onboarding.welcomeTour`; any close counts as seen; the first-run Studio setup waits for it) and again from its own button in the title bar (beside About, `AppTitleBar`), the start screen and Settings → Interface:
  - Eleven steps — welcome, MCP, AI providers, the assistant, the board, the Sound tab, the Clip tab, the Effects tab, the Agent page, the studio, ready
  - Its screenshots are `public/tour/<name>-<light|dark>.webp` captured from the app (a throwaway demo project through the MCP tools, webview zoom 2.5 with the window sized to the frame in CSS pixels times 2.5 — it may be larger than the screen and is still captured whole — the MCP, AI providers and Agent pages cropped to the page, CSS transitions off while the `dark` class is toggled for the dark set, so no light colors are caught mid-fade; WebP quality 94) with markers in percent, one per numbered point (`WelcomeTourConfig.test.ts`), so a visible UI change re-captures them and checks the markers.

## Tips

- Tips (`src/Application/Tips`, `TipsProvider`): small anchored hints introduce NoDAW while the assistant works, chat and MCP alike — it reads the assistant's committed score batches and templates (`ProjectScoreDocument.watchAgentCommits`/`agentReplaced`, `TipSignalReader`), the sound effects it keeps while its turn holds the edit lock, and the lock's release as the turn's end (`useAgentTipSignals`).
- The catalog (`TipsConfig.ts`): action tips point at what to click and pulse it (a track's sound → the Sound tab's instrument panel marked, its effects → the effect's settings card, a new sound effect → rail Effects), info tips only tell (the chat focus the first time a selection on the board becomes it — `focused` on `TipsProvider`, pointing at the composer's focus chips: the next message reads "this" and "here" as the selection, a request about the whole song still covers it; export after a turn that edited, once the track tips are done; project instructions, skills and the welcome tour after enough turns and minutes).
- `TipCoach` paces them: one at a time, 45 s apart, three per session, each at most once a session and `maxShows` in all, never while the user types, drags, has a menu or dialog open, an assistant turn or MCP edits run or the window is hidden; what the assistant did waits 10 minutes from when the user could see it.
- Elements mark themselves `data-tip-anchor` (+ `data-tip-key` per track) and `data-tip-target` (`TipAnchors`, `TipHighlight`, outlines in `index.css`).
- Each tip (`TipPopover`, non-modal, never takes the focus) has OK (may come back another session), Don't show again (that tip) and a gear to Settings → Interface → Tips, the one switch for all of them with Show all tips again (preference `tips`: `enabled`, `hidden`, `followed`, `shown`, `turns`).

## Hidden: the A/B comparison

- The A/B comparison is hidden: the transport's pin and A/B buttons and the Play before / Play after / Audition buttons on the tool cards of the assistant's chat and the MCP server's call log are not shown (`SHOW_AB_COMPARISON` false in `src/Views/Config/AppConfig/Config/HiddenFeatures.ts`; their tests are skipped while it is).
- `PlaybackAudition` and the session's audition calls stay in place; no agent or MCP tool exposes A/B.
- Keep it hidden unless the maintainers decide otherwise.

## Desktop feel

- Dense, informative UI; mode and layout changes are animated, never snapped.
- Animations stay restrained: soft fades and simple wipes, no glows or special effects.

## Desktop shortcuts and selection

- Desktop feel: no text selection outside inputs and chat, no webview context menu, no webview find bar or print dialog (`BrowserShortcutGuard` claims Ctrl+F, F3, Ctrl+G and Ctrl+P by physical key).

## App exit

- App exit (`src-tauri/src/shutdown.rs`): the event loop runs through `run_return` and the app ends with `_exit` after killing its WebKit web content processes and flushing stdio — `exit()` ran C++ static destructors (sfizz) and ONNX Runtime's exit hook while the audio callback and other detached threads still ran, and WebKit's web process aborted with "free(): corrupted unsorted chunks" when its Skia GPU painting threads released EGL contexts after Mesa's exit handler had freed the display (confirmed on a core dump; WebKit bug 303336).
- Nothing NoDAW keeps depends on an exit handler.
