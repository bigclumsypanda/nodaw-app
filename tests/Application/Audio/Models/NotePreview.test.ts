import { describe, expect, it, vi } from "vitest";

import { NOTE_PREVIEW_MS } from "@/Application/Audio/Config/NotePreviewConfig";
import { NotePreview } from "@/Application/Audio/Models/NotePreview";
import type { EnginePreviewNote } from "@/Application/Ports/Interfaces/EnginePreviewNote";

describe("NotePreview", () => {
  it("plays a note on the track and releases it a moment later, and stays quiet when the engine refuses", async () => {
    vi.useFakeTimers();

    const sent: EnginePreviewNote[] = [];
    const preview = new NotePreview({ playbackPreviewNote: (note) => (sent.push(note), Promise.resolve()) });

    preview.play("keys", 64, 90);
    await vi.advanceTimersByTimeAsync(NOTE_PREVIEW_MS - 1);

    expect(sent).toEqual([{ track: "keys", pitch: 64, velocity: 90, id: 0, on: true }]);

    await vi.advanceTimersByTimeAsync(1);

    expect(sent[1]).toEqual({ track: "keys", pitch: 64, velocity: 90, id: 0, on: false });

    const refused = new NotePreview({ playbackPreviewNote: () => Promise.reject(new Error("no plan loaded")) });

    refused.play("keys", 64, 90);
    await vi.runAllTimersAsync();
    vi.useRealTimers();
  });
});
