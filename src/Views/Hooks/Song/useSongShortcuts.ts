import { useEffect, useRef } from "react";

import { SongShortcutResolver } from "@/Views/Models/Song/Models/SongShortcutResolver";

import type { SongShortcutHandlers } from "./Interfaces/SongShortcutHandlers";

export function useSongShortcuts(handlers: SongShortcutHandlers): void
{
  const latest = useRef(handlers);

  latest.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = SongShortcutResolver.resolve(event);

      const current = latest.current;

      if (action === null || (action.kind === "audio" && current.onAudio?.(action.command) !== true)) {
        return;
      }

      event.preventDefault();

      switch (action.kind) {
        case "togglePlay":
          current.onTogglePlay();

          return;

        case "toggleLoop":
          current.onToggleLoop();

          return;

        case "jump":
          current.onJump(action.direction);

          return;

        case "toggleMute":
          current.onToggleMute();

          return;

        case "toggleSolo":
          current.onToggleSolo();

          return;

        case "clearSelection":
          current.onClearSelection();

          return;

        case "deleteClip":
          current.onDeleteClip();

          return;

        case "audio":
          return;
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
