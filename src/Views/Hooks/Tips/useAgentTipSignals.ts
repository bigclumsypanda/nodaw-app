import { useEffect, useEffectEvent } from "react";

import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";
import { TipSignalReader } from "@/Application/Tips/Models/TipSignalReader";
import type { TipSignal } from "@/Application/Tips/Types/TipSignal";

export function useAgentTipSignals(files: ProjectFileService, soundEffects: SoundEffectLibrary, onSignal: (signal: TipSignal) => void): void
{
  const signal = useEffectEvent(onSignal);

  useEffect(() => {
    let working = files.editLock.state().agent;
    let edited = false;
    let effects = soundEffects.list();

    const stopCommits = files.scores.watchAgentCommits((change) => {
      edited = true;

      for (const entry of TipSignalReader.of(change)) {
        signal(entry);
      }
    });

    const stopEffects = soundEffects.subscribe(() => {
      const next = soundEffects.list();

      if (working && next[0] !== undefined && next[0] !== effects[0]) {
        signal({ kind: "soundEffect" });
      }

      effects = next;
    });

    const stopLock = files.editLock.subscribe(() => {
      const now = files.editLock.state().agent;

      if (working && !now) {
        signal({ kind: "turnFinished", edited });
        edited = false;
      }

      working = now;
    });

    return () => {
      stopCommits();
      stopEffects();
      stopLock();
    };
  }, [files, soundEffects]);
}
