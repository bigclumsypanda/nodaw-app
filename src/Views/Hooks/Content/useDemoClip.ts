import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { DemoClipPlayer } from "@/Views/Lib/Audio/DemoClipPlayer";
import type { DemoClipControls } from "@/Views/Models/Content/Interfaces/DemoClipControls";
import { useContent } from "@/Views/Providers/Content/content-context";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";

export function useDemoClip(): DemoClipControls
{
  const { t } = useTranslation("content");
  const { notify } = useNotifications();
  const { demo } = useContent();
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useMemo(() => new DemoClipPlayer(), []);
  const generation = useRef(0);

  useEffect(() => () => {
    generation.current += 1;
    player.dispose();
  }, [player]);

  const stop = useCallback((): void => {
    generation.current += 1;
    player.stop();
    setPlaying(null);
  }, [player]);

  const play = useCallback((id: string): void => {
    generation.current += 1;

    const current = generation.current;
    const isCurrent = (): boolean => generation.current === current;

    player.stop();
    setPlaying(id);

    void demo(id)
      .then((clip) => player.play({ base64: clip, isCurrent, onEnded: () => setPlaying((shown) => (shown === id && isCurrent() ? null : shown)) }))
      .catch(() => {
        if (isCurrent()) {
          setPlaying(null);
          notify(t("pack.demoFailed"), { tone: "error" });
        }
      });
  }, [demo, notify, player, t]);

  return { playing, play, stop };
}
