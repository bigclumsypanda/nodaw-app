import { useEffect, useRef } from "react";

import type { ShellShortcutHandlers } from "./Interfaces/ShellShortcutHandlers";

export function useShellShortcuts(handlers: ShellShortcutHandlers): void
{
  const latest = useRef(handlers);

  latest.current = handlers;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const current = latest.current;
      const key = event.key.toLowerCase();

      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }

      if (key === "o") {
        event.preventDefault();
        current.onOpen();

        return;
      }

      if (!current.projectOpen) {
        return;
      }

      if (key === "s") {
        event.preventDefault();
        current.onSave(event.shiftKey);
      }

      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable=true]") !== null) {
        return;
      }

      if (event.key === "PageUp" || event.key === "PageDown") {
        event.preventDefault();
        current.onStepSong(event.key === "PageUp" ? -1 : 1);

        return;
      }

      if (key === "z") {
        event.preventDefault();

        if (event.shiftKey) {
          current.onRedo();
        } else {
          current.onUndo();
        }
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
