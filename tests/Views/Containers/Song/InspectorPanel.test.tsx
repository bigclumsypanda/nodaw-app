import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { InspectorPanel } from "@/Views/Containers/Song/InspectorPanel";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seededService(score = EXAMPLE_SCORE): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Inspector");
  service.update(SongScores.with(service, score), "seed", "test");

  return service;
}

function frozenScore(): string
{
  const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "freezeClip", address: { track: "drums", section: "A", occurrence: null, variant: null } }]);

  if (!result.ok) {
    throw new Error(result.error);
  }

  return result.text;
}

const PAD_SELECTION: SongSelection = {
  part: { section: "B", occurrence: 1, variant: "calm" },
  parts: [{ section: "B", occurrence: 1, variant: "calm" }],
  track: "pad",
  cell: null,
  previewVariant: null,
};

function Harness({ service, selection, onQuickAsk }: {
  readonly service: ProjectFileService;
  readonly selection: SongSelection;
  readonly onQuickAsk?: (message: string) => void;
})
{
  const [score, setScore] = useState(service.activeSong().score);

  useEffect(() => service.subscribe(() => setScore(service.activeSong().score)), [service]);

  return (
    <InspectorPanel
      projectFiles={service}
      score={score}
      selection={selection}
      {...(onQuickAsk === undefined ? {} : { onQuickAsk })}
    />
  );
}

describe("InspectorPanel", () => {
  it("shows the song at a glance with nothing selected", () => {
    render(<Harness selection={{ ...PAD_SELECTION, track: null, part: null }} service={seededService()} />);

    expect(screen.getByTestId("inspector-song").textContent).toContain("BPM");
    expect(screen.getByTestId("inspector-song").textContent).toContain("Tracks");
  });

  it("shows the sound by name, where the track plays, the form context and declared macros with bindings", () => {
    render(<Harness selection={PAD_SELECTION} service={seededService()} />);

    expect(screen.getByTestId("inspector-track").textContent).toBe("pad");
    expect(screen.getByTestId("inspector-part").textContent).toBe("B#1/calm");
    expect(screen.getByTestId("inspector-sound").textContent).toContain("Warm pad");
    expect(screen.getByTestId("inspector-sound").textContent).toContain("synth/warm-pad");
    expect(screen.getByTestId("inspector-plays-in").textContent).toContain("A");
    expect(screen.getByTestId("inspector-part-detail").textContent).toContain("8 bars");
    expect(screen.getByTestId("inspector-binding-brightness").textContent).toContain("sound.cutoff");
    expect(screen.getByRole("slider", { name: "pad.brightness" })).toBeTruthy();
  });

  it("marks an inactive macro after the generator clip freezes", () => {
    render(<Harness selection={{ ...PAD_SELECTION, track: "drums", part: null }} service={seededService(frozenScore())} />);

    expect(screen.getByTestId("inspector-macro-energy").getAttribute("data-inactive")).toBe("true");
    expect(screen.getByTestId("inspector-macro-energy-inactive").textContent).toBe("Inactive");
  });

  it("writes one setMacro per slider commit and Undo restores the value", () => {
    const service = seededService();
    const before = service.activeSong().score;
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness selection={PAD_SELECTION} service={service} />);

    fireEvent.keyDown(screen.getByRole("slider", { name: "pad.brightness" }), { key: "ArrowRight" });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]?.[0]).toMatchObject({ kind: "setMacro", track: "pad", name: "brightness" });

    act(() => service.undo());

    expect(service.activeSong().score).toBe(before);
  });

  it("sends a quick ask through the shell callback", () => {
    const onQuickAsk = vi.fn();

    render(<Harness onQuickAsk={onQuickAsk} selection={PAD_SELECTION} service={seededService()} />);

    fireEvent.click(screen.getByRole("button", { name: /^Warmer/ }));

    expect(onQuickAsk).toHaveBeenCalledTimes(1);
    expect(onQuickAsk).toHaveBeenCalledWith("Make it warmer.");
  });
});
