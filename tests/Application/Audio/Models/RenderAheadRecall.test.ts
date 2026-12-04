import { describe, expect, it } from "vitest";

import type { RenderAheadTrack } from "@/Application/Audio/Interfaces/RenderAheadTrack";
import { RenderAheadRecall } from "@/Application/Audio/Models/RenderAheadRecall";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { BouncedTrack, RenderAheadPort, StoredBounce } from "@/Application/Ports/Interfaces/RenderAheadPort";

const track = (key: string): RenderAheadTrack => ({ track: key, chain: 0, weight: 1, request: { key, plan: {} as RenderPlan, regions: [], preRollFrames: 96_000 } });
const bounced = (key: string): BouncedTrack => ({ path: `@bounced/${key}.wav`, frames: 1, rendered: 0, reused: 0, elapsedMs: 0 });

describe("RenderAheadRecall", () => {
  it("asks the disk for each stem key once per song and tells the store what is there or gone", async () => {
    const asked: (readonly string[])[] = [];
    let failing = false;

    const port = {
      storedRenderAhead: (keys: readonly string[]): Promise<readonly StoredBounce[]> => {
        asked.push(keys);

        return failing ? Promise.reject(new Error("no native side")) : Promise.resolve(keys.filter((key) => key !== "gone").map((key) => ({ key, bounced: bounced(key) })));
      },
    } as unknown as RenderAheadPort;

    const ready = new Map<string, string>([["gone", "@bounced/gone.wav"]]);

    const store = {
      adopt: (key: string, found: BouncedTrack | null): boolean => {
        const before = ready.get(key);

        if (found === null) {
          ready.delete(key);
        } else {
          ready.set(key, found.path);
        }

        return before !== ready.get(key);
      },
    };

    const recall = new RenderAheadRecall(port);

    expect(await recall.recall([track("a"), track("gone")], store)).toBe(true);
    expect([...ready]).toEqual([["a", "@bounced/a.wav"]]);

    expect(await recall.recall([track("a"), track("b")], store)).toBe(true);
    expect(asked).toEqual([["a", "gone"], ["b"]]);
    expect(await recall.recall([track("a"), track("b")], store)).toBe(false);

    recall.reset();
    failing = true;
    expect(await recall.recall([track("a")], store)).toBe(false);
    expect(ready.get("a")).toBe("@bounced/a.wav");
  });
});
