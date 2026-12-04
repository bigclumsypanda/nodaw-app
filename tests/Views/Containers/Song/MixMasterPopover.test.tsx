import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { MixMasterPopover } from "@/Views/Containers/Song/MixMasterPopover";
import { autoMasterReportFixture } from "@test/Fakes/AutoMasterReportFixture";

describe("MixMasterPopover", () => {
  it("shows the automatic EQ and loudness and writes each switch as a master command", () => {
    const onApply = vi.fn<(commands: readonly ScoreCommand[]) => void>();
    const pick = vi.fn();
    const toggle = vi.fn();

    const master = autoMasterReportFixture({
      state: "measured",
      measuredBandsDb: Array.from({ length: 30 }, () => -18),
      bands: [{ shape: "highShelf", hz: 8_000, gainDb: 1.5, q: 0.7 }],
      loudness: { gainDb: 6.2, source: "measured", measuredLufs: -20.9, targetLufs: -14 },
      reference: "club",
    });

    render(<MixMasterPopover master={master} reference={{ pick, remeasure: null, toggle, playing: false }} onApply={onApply} />);
    fireEvent.click(screen.getByTestId("mix-master-trigger"));

    expect(screen.getByTestId("mix-master-eq").textContent).toBe("+1.5 dB @ 8000 Hz");
    expect(screen.getByTestId("mix-master-loudness").textContent).toBe("Loudness gain +6.2 dB, measured toward -14 LUFS");
    expect(screen.getByTestId("mix-tone-chart")).toBeTruthy();

    fireEvent.click(screen.getByTestId("mix-master-clip"));
    fireEvent.click(screen.getByTestId("mix-master-clear-reference"));
    fireEvent.click(screen.getByTestId("mix-master-pick-reference"));
    fireEvent.click(screen.getByTestId("mix-master-play-reference"));

    expect(onApply.mock.calls.map((call) => call[0])).toEqual([
      [{ kind: "setMaster", params: { clip: "off" } }],
      [{ kind: "setMaster", params: { reference: "off" } }],
    ]);

    expect(pick).toHaveBeenCalledOnce();
    expect(toggle).toHaveBeenCalledOnce();
  });
});
