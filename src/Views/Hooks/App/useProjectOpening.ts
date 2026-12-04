import { useCallback, useState, useSyncExternalStore } from "react";

import type { PlaybackPreparation } from "@/Application/Audio/Models/PlaybackPreparation";
import type { RenderAheadStore } from "@/Application/Audio/Models/RenderAheadStore";
import type { OpeningPluginSource } from "@/Views/Models/App/Interfaces/OpeningPluginSource";

import type { ProjectOpening } from "./Interfaces/ProjectOpening";
import { useOpeningProgress } from "./useOpeningProgress";
import { usePlaybackPreparing } from "./usePlaybackPreparing";

export function useProjectOpening(
  project: { readonly id: string; readonly name: string } | null,
  song: string | null,
  preparation: PlaybackPreparation,
  plugins: OpeningPluginSource,
  renderAhead: RenderAheadStore,
): ProjectOpening
{
  const preparing = usePlaybackPreparing(preparation);
  const loads = useSyncExternalStore(useCallback((listener: () => void) => preparation.subscribe(listener), [preparation]), () => preparation.state());
  const [file, setFile] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ readonly id: string | null; readonly after: number }>({ id: null, after: 0 });
  const id = project?.id ?? null;

  if (opened.id !== id) {
    setOpened({ id, after: loads.finished + loads.active });
  }

  const named = useCallback(async (name: string, open: () => Promise<void>): Promise<void> => {
    setFile(name);

    try {
      await open();
    } finally {
      setFile(null);
    }
  }, []);

  const tracks = useSyncExternalStore(useCallback((listener: () => void) => renderAhead.subscribe(listener), [renderAhead]), () => renderAhead.snapshot().opening);
  const skip = useCallback(() => renderAhead.skipOpening(), [renderAhead]);
  const waiting = project !== null && opened.id === id && loads.finished <= opened.after;
  const caching = tracks !== null && project !== null && song !== null;
  const [whole, setWhole] = useState(false);
  const covering = waiting || (whole && caching && !preparing);

  if (covering !== whole) {
    setWhole(covering);
  }

  const shown = file !== null || waiting || (preparing && song !== null) || caching;
  const progress = useOpeningProgress(preparation, plugins, shown);

  if (file !== null) {
    return { name: file, phase: "file", progress, tracks, skip, named };
  }

  if (covering && project !== null) {
    return { name: project.name, phase: "song", progress, tracks, skip, named };
  }

  return { name: (preparing || caching) && song !== null ? song : null, phase: "switch", progress, tracks, skip, named };
}
