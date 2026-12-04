// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { ListenToolCard } from "@/Views/Components/Chat/ListenToolCard";
import { I18nInitializer } from "@/Views/Translations";

const LISTEN_OUTPUT = JSON.stringify({
  range: { fromFrame: 1000, toFrame: 2000, label: "A#1", clamped: false, seamPeriodFrames: null },
  findings: [
    {
      id: "ceiling",
      class: "fault",
      location: { fromFrame: 1200, toFrame: 1500, bar: 2 },
      evidence: "true peak 0.30 dBFS is above the 0.00 dBFS ceiling",
      confidence: 1,
    },
    {
      id: "loudness",
      class: "contract",
      location: { fromFrame: 1000, toFrame: 2000, bar: null },
      evidence: "integrated -10.0 LUFS misses the streaming target -14 ±1.5",
      confidence: 0.9,
    },
    {
      id: "bands",
      class: "observation",
      location: { fromFrame: 1000, toFrame: 2000, bar: null },
      evidence: "band balance low/mid/high -12.0/-9.0/-15.0 dB",
      confidence: 0.4,
    },
  ],
  eventWindow: { durationMs: 2302, rmsDbfs: -18.1, peakDbfs: -0.3, attackMs: 3.7, centroidHz: 558 },
  warnings: [],
});

function activity(overrides: Partial<ChatToolActivity> = {}): ChatToolActivity
{
  return {
    toolCallId: "call-listen",
    toolName: "listen",
    kind: "read",
    status: "succeeded",
    input: JSON.stringify({ section: "A", occurrence: 1 }),
    output: LISTEN_OUTPUT,
    summary: "listen: 1 fault; 1 contract violation; 1 observation.",
    detail: null,
    revision: null,
    operationId: null,
    durationMs: 120,
    affectedIds: [],
    preview: { mediaType: "image/png", dataBase64: "aGVsbG8=", width: 240, height: 40, subject: "listen A#1" },
    ...overrides,
  };
}

describe("ListenToolCard", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("renders the strip thumbnail, findings by class and the event window", () => {
    render(<ListenToolCard activity={activity()} />);

    expect(screen.getByTestId("listen-strip")).toHaveAttribute("src", "data:image/png;base64,aGVsbG8=");

    const faults = screen.getByTestId("listen-group-fault");
    const contracts = screen.getByTestId("listen-group-contract");
    const observations = screen.getByTestId("listen-group-observation");

    expect(faults).toHaveTextContent("true peak 0.30 dBFS is above the 0.00 dBFS ceiling");
    expect(faults).toHaveTextContent("100% confidence");
    expect(contracts).toHaveTextContent("integrated -10.0 LUFS misses the streaming target -14 ±1.5");
    expect(contracts).toHaveTextContent("90% confidence");
    expect(observations).toHaveTextContent("band balance low/mid/high -12.0/-9.0/-15.0 dB");
    expect(observations).toHaveTextContent("40% confidence");
    expect(screen.getByTestId("listen-event-window")).toHaveTextContent("2302 ms");
    expect(screen.getByTestId("listen-event-window")).toHaveTextContent("RMS -18.1 dBFS");
  });

  it("loops a finding's own frame range on click", () => {
    const loop = vi.fn();

    render(<ListenToolCard activity={activity()} onLoopRange={loop} />);

    fireEvent.click(screen.getByRole("button", { name: /true peak 0.30 dBFS/ }));

    expect(loop).toHaveBeenCalledWith(1200, 1500);
  });

  it("falls back to the result range when a finding has no window", () => {
    const loop = vi.fn();

    render(<ListenToolCard activity={activity()} onLoopRange={loop} />);

    fireEvent.click(screen.getByRole("button", { name: /integrated -10.0 LUFS/ }));

    expect(loop).toHaveBeenCalledWith(1000, 2000);
  });

  it("shows the failure detail compactly", () => {
    render(<ListenToolCard activity={activity({ status: "failed", detail: "audio analysis is unavailable in this runtime (dev:web)", preview: null, output: null })} />);

    expect(screen.getByTestId("listen-error")).toHaveTextContent("audio analysis is unavailable in this runtime (dev:web)");
    expect(screen.queryByTestId("listen-strip")).not.toBeInTheDocument();
  });
});
