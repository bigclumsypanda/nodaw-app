// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToolIoSanitizer } from "@/Application/Agents/Tools/ToolIoSanitizer";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { MusicToolCard } from "@/Views/Components/Chat/MusicToolCard";
import { SHOW_AB_COMPARISON } from "@/Views/Config/AppConfig/Config/HiddenFeatures";
import { I18nInitializer } from "@/Views/Translations";

function activity(overrides: Partial<ChatToolActivity> & Pick<ChatToolActivity, "toolName">): ChatToolActivity
{
  return {
    toolCallId: "call-1",
    kind: "mutation",
    status: "succeeded",
    summary: "raw tool summary",
    detail: null,
    revision: null,
    operationId: null,
    durationMs: null,
    affectedIds: [],
    ...overrides,
  };
}

describe("MusicToolCard", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it.each([
    {
      toolName: "write_tracks",
      input: ToolIoSanitizer.compactToolPayload({ tracks: [{ id: "lead", clips: [{ section: "A" }, { section: "B" }] }, { id: "pad", clips: [{ section: "A" }] }] }),
      expected: "Wrote 2 tracks · 3 clips",
    },
    {
      toolName: "set_mix",
      input: ToolIoSanitizer.compactToolPayload({ mix: [{ track: "bass", params: { level: -2 } }, { track: "pad", params: { space: 0.2 } }] }),
      expected: "Mix: bass -2 dB, pad space +0.2",
    },
    {
      toolName: "set_sound",
      input: ToolIoSanitizer.compactToolPayload({ sounds: [{ track: "pad", preset: "synth/warm-pad" }] }),
      expected: "Assigned `synth/warm-pad` to `pad`",
    },
    {
      toolName: "make_sfx",
      output: ToolIoSanitizer.compactToolPayload({ sets: [{ prefix: "ui-click", count: 3 }, { prefix: "coin", count: 2 }] }),
      expected: "Made 5 variants across 2 sets",
    },
    {
      toolName: "make_template",
      output: ToolIoSanitizer.compactToolPayload({ card: "lofi", form: ["intro", "A", "outro"] }),
      expected: "Applied the `lofi` template (intro A outro)",
    },
    {
      toolName: "write_sfx",
      output: ToolIoSanitizer.compactToolPayload({ name: "ui-click", sound: "sfx/ui-click", usedBy: ["pad"] }),
      expected: "Wrote `sfx/ui-click` (used by pad)",
    },
  ])("summarizes $toolName as '$expected'", ({ toolName, input, output, expected }) => {
    render(<MusicToolCard activity={activity({ toolName, input: input ?? null, output: output ?? null })} />);

    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.queryByText("raw tool summary")).not.toBeInTheDocument();
    expect(screen.getByText(toolName)).toBeInTheDocument();
  });

  it("shows the bounded failure detail instead of a computed summary", () => {
    render(
      <MusicToolCard
        activity={activity({
          toolName: "set_sound",
          status: "failed",
          input: JSON.stringify({ sounds: [{ track: "pad", preset: "synth/nope" }] }),
          detail: "Unknown preset `synth/nope`; call find_sounds.",
        })}
      />,
    );

    expect(screen.getByText("Unknown preset `synth/nope`; call find_sounds.")).toBeInTheDocument();
    expect(screen.getByTestId("tool-card-mutation")).toHaveAttribute("data-tool-status", "failed");
  });

  it.skipIf(!SHOW_AB_COMPARISON)("offers Play before / Play after on a mutation and invokes both", () => {
    const before = vi.fn();
    const after = vi.fn();

    render(<MusicToolCard activity={activity({ toolName: "write_tracks", revision: 7 })} onAuditionBefore={before} onAuditionAfter={after} />);

    fireEvent.click(screen.getByRole("button", { name: "Play before" }));
    fireEvent.click(screen.getByRole("button", { name: "Play after" }));

    expect(before).toHaveBeenCalledTimes(1);
    expect(before).toHaveBeenCalledWith(7);
    expect(after).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledWith(7);
  });

  it.skipIf(!SHOW_AB_COMPARISON)("auditions each card by its own revision, not the latest card's", () => {
    const older = vi.fn();
    const latest = vi.fn();

    render(<MusicToolCard activity={activity({ toolName: "set_mix", revision: 6 })} onAuditionBefore={older} />);
    render(<MusicToolCard activity={activity({ toolName: "set_mix", revision: 7 })} onAuditionBefore={latest} />);

    const buttons = screen.getAllByRole("button", { name: "Play before" });

    fireEvent.click(buttons[0]!);
    fireEvent.click(buttons[1]!);

    expect(older).toHaveBeenCalledWith(6);
    expect(latest).toHaveBeenCalledWith(7);
  });

  it("does not offer before/after on a read tool", () => {
    render(<MusicToolCard activity={activity({ toolName: "get_song", kind: "read" })} onAuditionBefore={vi.fn()} onAuditionAfter={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "Play before" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play after" })).not.toBeInTheDocument();
  });

  it("keeps the raw summary for a music tool without a dedicated mapping", () => {
    render(<MusicToolCard activity={activity({ toolName: "set_song", summary: "set_song (2 changes)" })} />);

    expect(screen.getByText("set_song (2 changes)")).toBeInTheDocument();
  });
});
