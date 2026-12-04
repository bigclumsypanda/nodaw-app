import { describe, expect, it } from "vitest";

import type { NoteActivity } from "@/Application/Audio/Interfaces/NoteActivity";
import { StemWindows } from "@/Application/Audio/Models/StemWindows";

const SECOND = 48_000;

describe("StemWindows", () => {
  it("puts one loud held chord ahead of many soft early notes and offers spread-out alternatives", () => {
    const soft: NoteActivity[] = Array.from({ length: 30 }, (_, index) => ({ fromFrame: index * SECOND / 3, toFrame: index * SECOND / 3 + SECOND / 4, weight: (30 / 127) ** 2 }));
    const loud: NoteActivity = { fromFrame: 40 * SECOND, toFrame: 59 * SECOND, weight: 1 };
    const windows = StemWindows.candidates([...soft, loud], 60 * SECOND);

    expect(windows[0]?.fromFrame).toBeLessThanOrEqual(40 * SECOND);
    expect(windows[0]?.toFrame).toBeGreaterThan(40 * SECOND);
    expect(windows.length).toBeLessThanOrEqual(3);
    expect(windows.some((window) => window.fromFrame === 0)).toBe(true);
  });

  it("offers nothing for a track without notes and the whole song when it is short", () => {
    expect(StemWindows.candidates([], 60 * SECOND)).toEqual([]);
    expect(StemWindows.candidates([{ fromFrame: 0, toFrame: SECOND, weight: 1 }], 8 * SECOND)).toEqual([{ fromFrame: 0, toFrame: 8 * SECOND }]);
  });
});
