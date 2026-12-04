import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { useSoundAudition } from "@/Views/Hooks/Song/useSoundAudition";

const TEXT = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form A:4
track pad sound=synth/warm-pad role=pad
`;

function fakeSession(): { readonly session: PlaybackSession; readonly calls: string[] }
{
  const calls: string[] = [];

  const session = {
    preview: (text: string | null) => {
      calls.push(text === null ? "preview:own" : `preview:${/sound=(\S+)/u.exec(text)?.[1] ?? "?"}`);

      return Promise.resolve(true);
    },
    play: () => Promise.resolve(calls.push("play")),
    pause: () => Promise.resolve(calls.push("pause")),
    clearLoop: () => Promise.resolve(calls.push("clearLoop")),
    loopFrames: () => Promise.resolve(calls.push("loopFrames")),
    loopSection: () => Promise.resolve(calls.push("loopSection")),
  };

  return { session: session as unknown as PlaybackSession, calls };
}

function useAudition(playing: boolean, session: PlaybackSession, onSolo = vi.fn(() => Promise.resolve()))
{
  return useSoundAudition({
    session,
    score: TEXT,
    parsed: ScoreParser.parse({ text: TEXT }),
    performed: null,
    parts: [],
    selectedPart: null,
    playing,
    engineLoop: null,
    soloOf: () => false,
    onSolo,
    onLoopValue: vi.fn(),
    onCommit: vi.fn(),
  });
}

describe("useSoundAudition", () => {
  it("tries a sound in a Listen session and drops it when the transport stops", async () => {
    const { session, calls } = fakeSession();
    const onSolo = vi.fn(() => Promise.resolve());
    const view = renderHook(({ playing }) => useAudition(playing, session, onSolo), { initialProps: { playing: false } });

    act(() => view.result.current.toggleTry("pad", "synth/sub-bass"));

    expect(view.result.current.listening).toBe(true);
    await waitFor(() => expect(view.result.current.tried).toEqual({ track: "pad", sound: "synth/sub-bass", loading: false }));

    view.rerender({ playing: true });
    view.rerender({ playing: false });

    await waitFor(() => expect(calls).toEqual(["preview:synth/sub-bass", "play", "pause", "preview:own", "clearLoop"]));
    expect(view.result.current.tried).toBeNull();
    expect(view.result.current.listening).toBe(false);
    expect(onSolo.mock.calls).toEqual([["pad", true], ["pad", false]]);
  });

  it("ends the tried sound with the Listen session's Stop", async () => {
    const { session, calls } = fakeSession();
    const view = renderHook(() => useAudition(true, session));

    act(() => view.result.current.toggleTry("pad", "synth/sub-bass"));
    act(() => view.result.current.toggleListen("pad"));

    await waitFor(() => expect(calls.at(-1)).toBe("clearLoop"));
    expect(calls).toContain("preview:own");
    expect(calls).not.toContain("pause");
    expect(view.result.current.tried).toBeNull();
    expect(view.result.current.listening).toBe(false);
  });
});
