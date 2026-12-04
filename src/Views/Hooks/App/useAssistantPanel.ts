import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";

import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

import type { AssistantPanel } from "./Interfaces/AssistantPanel";

export function useAssistantPanel(): AssistantPanel
{
  const preferences = usePreferences();
  const [open, setOpen] = useState(true);
  const panelRef = useRef<PanelImperativeHandle | null>(null);
  const remembered = useRef<boolean | null>(null);
  const applied = useRef<PanelImperativeHandle | null>(null);

  useEffect(() => {
    let cancelled = false;

    void preferences.getAssistantPanel().then((stored) => {
      if (cancelled) {
        return;
      }

      remembered.current = stored.open;

      if (!stored.open) {
        panelRef.current?.collapse();
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [preferences]);

  const onResize = useCallback((widthPixels: number) => {
    const next = widthPixels > 0;
    const panel = panelRef.current;

    setOpen(next);

    if (remembered.current === null || panel === null) {
      return;
    }

    if (applied.current !== panel) {
      applied.current = panel;

      if (next && !remembered.current) {
        panel.collapse();
      }

      return;
    }

    if (next !== remembered.current) {
      remembered.current = next;
      void preferences.updateAssistantPanel({ open: next }).catch(() => undefined);
    }
  }, [preferences]);

  const reveal = useCallback(() => panelRef.current?.expand(), []);

  const toggle = useCallback((): void => {
    const panel = panelRef.current;

    if (panel === null) {
      return;
    }

    if (panel.isCollapsed()) {
      panel.expand();
    } else {
      panel.collapse();
    }
  }, []);

  return useMemo(() => ({ open, panelRef, onResize, toggle, reveal }), [onResize, open, reveal, toggle]);
}
