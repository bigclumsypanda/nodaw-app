import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ClipTextEditor } from "@/Views/Containers/Song/ClipTextEditor";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seededService(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Editor");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

describe("ClipTextEditor", () => {
  it("applies an edited clip line as one Undo step", () => {
    const service = seededService();
    const before = service.activeSong().score;

    render(
      <ClipTextEditor
        projectFiles={service}
        score={service.activeSong().score}
        selection={{ track: "lead", section: "A", occurrence: 2, variant: null }}
        onClose={() => undefined}
      />,
    );

    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox");

    expect(textarea.value).toContain("lead A#2 melody");

    fireEvent.change(textarea, { target: { value: 'lead A#2 melody "1 - 2 - | 3 - - - | 5 - 4 - | 3 - - -"' } });
    expect(screen.getByTestId("clip-editor-validation").textContent).toContain("Valid");

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(screen.getByTestId("clip-editor-note").textContent).toContain("Applied");
    expect(service.activeSong().score).toContain('lead A#2 melody "1 - 2 - | 3 - - - | 5 - 4 - | 3 - - -"');

    service.undo();
    expect(service.activeSong().score).toBe(before);
  });

  it("shows the parser diagnostic and refuses to apply invalid text", () => {
    const service = seededService();

    render(
      <ClipTextEditor
        projectFiles={service}
        score={service.activeSong().score}
        selection={{ track: "lead", section: "A", occurrence: 2, variant: null }}
        onClose={() => undefined}
      />,
    );

    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox");

    fireEvent.change(textarea, { target: { value: 'lead A#2 banana "1"' } });

    const apply = screen.getByRole<HTMLButtonElement>("button", { name: "Apply" });

    expect(apply.disabled).toBe(true);
    expect(screen.getByTestId("clip-editor-validation").textContent).not.toContain("Valid");
  });

  it("rejects multi-line input, address changes and unexpandable patterns", () => {
    const service = seededService();

    render(
      <ClipTextEditor
        projectFiles={service}
        score={service.activeSong().score}
        selection={{ track: "lead", section: "A", occurrence: 2, variant: null }}
        onClose={() => undefined}
      />,
    );

    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox");
    const validation = (): string => screen.getByTestId("clip-editor-validation").textContent ?? "";

    fireEvent.change(textarea, { target: { value: 'lead A#2 melody "1"\ntrack evil sound=synth/x role=bass' } });
    expect(validation()).toContain("single line");

    fireEvent.change(textarea, { target: { value: 'bass B line "1 - - -"' } });
    expect(validation()).toContain("cannot be moved here");

    fireEvent.change(textarea, { target: { value: 'lead A#2 melody "5 6 k*999"' } });
    expect(validation()).toContain("exceeds the limit");
    expect((screen.getByRole<HTMLButtonElement>("button", { name: "Apply" })).disabled).toBe(true);

    fireEvent.change(textarea, { target: { value: "x".repeat(4_200) } });
    expect(validation()).toContain("longer than");
  });

  it("freezes a generated clip into explicit notes", () => {
    const service = seededService();

    render(
      <ClipTextEditor
        projectFiles={service}
        score={service.activeSong().score}
        selection={{ track: "pad", section: "A", occurrence: null, variant: null }}
        onClose={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Convert to notes" }));

    expect(screen.getByTestId("clip-editor-note").textContent).toContain("Converted");
    expect(service.activeSong().score).toContain("pad A");
  });
});
