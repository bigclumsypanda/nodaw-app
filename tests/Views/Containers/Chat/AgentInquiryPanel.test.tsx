import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { AgentInquiryPanel } from "@/Views/Containers/Chat/AgentInquiryPanel";
import { I18nInitializer } from "@/Views/Translations";

const PLAN = { durationFrames: 48_000, sampleRate: 48_000 } as unknown as RenderPlan;

function candidate(sound: string, name: string)
{
  return { sound, name, instrument: "electric-guitar" as const, origin: "Built-in synths", plan: PLAN, milliseconds: 2000 };
}

describe("AgentInquiryPanel", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("shows the assistant's question above the composer and answers it with the button chosen", async () => {
    const inquiries = new AgentInquiries();

    render(<AgentInquiryPanel inquiries={inquiries} session={null} />);

    let waiting: Promise<unknown> = Promise.resolve();

    act(() => {
      waiting = inquiries.ask({ kind: "question", question: "Which mood?", options: [{ label: "Dark", description: "Minor and slow" }, { label: "Bright", description: "" }], recommended: 1 });
    });

    expect(screen.getByText("Which mood?")).toBeInTheDocument();
    expect(screen.getByTestId("agent-question-option-2")).toHaveTextContent("Recommended");

    fireEvent.click(screen.getByTestId("agent-question-option-1"));

    await expect(waiting).resolves.toEqual({ kind: "option", index: 0 });
    expect(screen.queryByTestId("agent-inquiry-panel")).not.toBeInTheDocument();
  });

  it("plays each offered sound, takes one pick per part and stops the sound once answered", async () => {
    const inquiries = new AgentInquiries();
    const session = { previewPlan: vi.fn(() => Promise.resolve()), endPreview: vi.fn(() => Promise.resolve()) };

    render(<AgentInquiryPanel inquiries={inquiries} session={session} />);

    let waiting: Promise<unknown> = Promise.resolve();

    act(() => {
      waiting = inquiries.ask({
        kind: "sounds",
        title: "",
        groups: [
          { part: "Guitar", role: "keys", candidates: [candidate("sfz/a/clean", "Clean"), candidate("sfz/a/crunch", "Crunch")] },
          { part: "Bass", role: "bass", candidates: [candidate("synth/sub-bass", "Sub bass")] },
        ],
      });
    });

    fireEvent.click(screen.getByTestId("agent-sound-listen-sfz/a/crunch"));

    expect(session.previewPlan).toHaveBeenCalledWith(PLAN);
    expect(screen.getByTestId("agent-sound-offer-use")).toBeDisabled();

    fireEvent.click(screen.getByTestId("agent-sound-pick-sfz/a/crunch"));
    fireEvent.click(screen.getByTestId("agent-sound-pick-synth/sub-bass"));
    fireEvent.click(screen.getByTestId("agent-sound-offer-use"));

    await expect(waiting).resolves.toEqual({ kind: "sounds", picks: [{ part: "Guitar", sound: "sfz/a/crunch" }, { part: "Bass", sound: "synth/sub-bass" }] });
    expect(session.endPreview).toHaveBeenCalled();
  });

  it("tells two parts apart by their place, even with the same sounds, and leaves the choice to the assistant on request", async () => {
    const inquiries = new AgentInquiries();

    render(<AgentInquiryPanel inquiries={inquiries} session={null} />);

    let waiting: Promise<unknown> = Promise.resolve();

    const offer = () =>
      inquiries.ask({
        kind: "sounds",
        title: "",
        groups: [
          { part: "Rhythm", role: "keys", candidates: [candidate("sfz/a/clean", "Clean")] },
          { part: "Lead", role: "lead", candidates: [candidate("sfz/a/clean", "Clean")] },
        ],
      });

    act(() => {
      waiting = offer();
    });

    const [rhythm, lead] = screen.getAllByTestId("agent-sound-pick-sfz/a/clean");

    fireEvent.click(rhythm as HTMLElement);
    expect(screen.getByTestId("agent-sound-offer-use")).toBeDisabled();

    fireEvent.click(lead as HTMLElement);
    fireEvent.click(screen.getByTestId("agent-sound-offer-use"));
    await expect(waiting).resolves.toEqual({ kind: "sounds", picks: [{ part: "Rhythm", sound: "sfz/a/clean" }, { part: "Lead", sound: "sfz/a/clean" }] });

    act(() => {
      waiting = offer();
    });

    fireEvent.click(screen.getByTestId("agent-sound-offer-delegate"));
    await expect(waiting).resolves.toEqual({ kind: "delegate" });
  });

  it("counts a candidate's phrase from when it sounds, and a stop while it loads ends it after the load", async () => {
    const inquiries = new AgentInquiries();
    const calls: string[] = [];
    let ready: () => void = () => undefined;

    const session = {
      previewPlan: vi.fn(() => {
        calls.push("preview-start");

        return new Promise<void>((resolve) => {
          ready = () => {
            calls.push("preview-ready");
            resolve();
          };
        });
      }),
      endPreview: vi.fn(() => {
        calls.push("endPreview");

        return Promise.resolve();
      }),
    };

    vi.useFakeTimers();
    render(<AgentInquiryPanel inquiries={inquiries} session={session} />);

    act(() => {
      void inquiries.ask({ kind: "sounds", title: "", groups: [{ part: "Bass", role: "bass", candidates: [candidate("synth/sub-bass", "Sub bass")] }] });
    });

    fireEvent.click(screen.getByTestId("agent-sound-listen-synth/sub-bass"));

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(calls).toEqual(["preview-start"]);

    await act(async () => {
      ready();
      await Promise.resolve();
    });

    act(() => {
      vi.advanceTimersByTime(1999);
    });

    expect(calls).toEqual(["preview-start", "preview-ready"]);

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(calls).toEqual(["preview-start", "preview-ready", "endPreview"]);

    fireEvent.click(screen.getByTestId("agent-sound-listen-synth/sub-bass"));
    fireEvent.click(screen.getByTestId("agent-sound-listen-synth/sub-bass"));

    await act(async () => {
      ready();
      await Promise.resolve();
    });

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(calls.slice(3)).toEqual(["preview-start", "endPreview", "preview-ready"]);
    vi.useRealTimers();
  });

  it("hands back the user's own words instead", async () => {
    const inquiries = new AgentInquiries();

    render(<AgentInquiryPanel inquiries={inquiries} session={null} />);

    let waiting: Promise<unknown> = Promise.resolve();

    act(() => {
      waiting = inquiries.ask({ kind: "question", question: "Keep the intro?", options: [{ label: "Yes", description: "" }], recommended: 0 });
    });

    fireEvent.change(screen.getByTestId("agent-question-own"), { target: { value: "shorter, half as long" } });
    fireEvent.click(screen.getByTestId("agent-question-send"));

    await expect(waiting).resolves.toEqual({ kind: "text", text: "shorter, half as long" });
  });
});
