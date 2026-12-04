import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { useSongAudioTools } from "@/Views/Hooks/Song/useSongAudioTools";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { EditLockContext } from "@/Views/Providers/EditLock/edit-lock-context";

const SCORE = ScoreParser.parse({
  text: `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form A:4 B:4
take T = f1 "take.mp3"
track vox take=T stem=vocals role=lead
vox A audio from=1 bars=2
`,
});

const CELL = { track: "vox", section: "A", occurrence: null, variant: null };

function tools(locked: boolean)
{
  const run = vi.fn(() => true);
  const onNote = vi.fn();
  const wrapper = ({ children }: { readonly children: ReactNode }) => <EditLockContext.Provider value={{ locked, playback: locked, agent: false }}>{children}</EditLockContext.Provider>;

  const { result } = renderHook(() =>
    useSongAudioTools({
      score: SCORE,
      performed: ExpansionEngine.expand(SCORE),
      parts: [],
      selection: { part: null, parts: [], track: "vox", cell: CELL, previewVariant: null },
      column: 0,
      telemetry: new PlaybackTelemetryStore(),
      run,
      onNote,
    }), { wrapper });

  return { result, run, onNote };
}

describe("useSongAudioTools", () => {
  it("runs the selected clip's actions by key, and makes them wait while the edit lock holds", () => {
    const open = tools(false);

    expect(open.result.current.shortcut("mute")).toBe(true);
    expect(open.run).toHaveBeenCalledWith([{ kind: "setClip", address: CELL, patch: { params: { mute: "on" } } }]);

    const locked = tools(true);

    for (const command of ["mute", "repeat", "split"] as const) {
      locked.result.current.shortcut(command);
    }

    expect(locked.run).not.toHaveBeenCalled();
    expect(locked.onNote).toHaveBeenCalledWith("While the song plays, only the faders, mute and solo work. Stop playback to edit.");
    expect(locked.result.current.shortcut("slip")).toBe(true);
  });
});
