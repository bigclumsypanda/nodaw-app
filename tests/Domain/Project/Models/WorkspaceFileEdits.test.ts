import { describe, expect, it } from "vitest";

import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { WorkspaceFileError } from "@/Domain/Project/Models/WorkspaceFileError";

const NOW = "2026-10-10T12:00:00.000Z";

function stored(name: string, hash: string, mediaType = "image/png", sizeBytes = 10): { name: string; mediaType: string; sizeBytes: number; sha256: string }
{
  return { name, mediaType, sizeBytes, sha256: hash.repeat(64) };
}

describe("WorkspaceFileEdits", () => {
  it("adds files under free names and points a content the project holds at the file already there", () => {
    const first = WorkspaceFileEdits.add(ProjectFileFactory.create(), [stored("cover.png", "a"), stored("cover.png", "b"), stored("brief", "c", "application/pdf")], NOW);
    const again = WorkspaceFileEdits.add(first.project, [stored("other name.png", "a")], NOW);

    expect(first.files.map((file) => [file.id, file.name])).toEqual([["f1", "cover.png"], ["f2", "cover (2).png"], ["f3", "brief.pdf"]]);
    expect(again.project).toEqual(first.project);
    expect(again.files[0]).toBe(first.files[0]);
  });

  it("refuses more files or bytes than a project holds", () => {
    const many = Array.from({ length: 129 }, (_, index) => ({ ...stored(`picture ${index}.png`, "0"), sha256: index.toString(16).padStart(64, "0") }));

    expect(() => WorkspaceFileEdits.add(ProjectFileFactory.create(), many, NOW)).toThrow(WorkspaceFileError);
    expect(() => WorkspaceFileEdits.add(ProjectFileFactory.create(), [stored("huge.png", "d", "image/png", 33 * 1024 * 1024)], NOW)).toThrow(WorkspaceFileError);
  });

  it("renames within the file's type and keeps its extension when the new name leaves it out", () => {
    const project = WorkspaceFileEdits.add(ProjectFileFactory.create(), [stored("cover.png", "a"), stored("logo.png", "b")], NOW).project;

    expect(WorkspaceFileEdits.rename(project, "f1", "  hero art ").files[0]?.name).toBe("hero art.png");
    expect(WorkspaceFileEdits.rename(project, "f1", "Hero.PNG").files[0]?.name).toBe("Hero.PNG");
    expect(() => WorkspaceFileEdits.rename(project, "f1", "logo")).toThrow("Another file is called logo.png.");
    expect(() => WorkspaceFileEdits.rename(project, "f1", "cover.pdf")).toThrow(WorkspaceFileError);
    expect(() => WorkspaceFileEdits.rename(project, "f1", "../cover")).toThrow(WorkspaceFileError);
    expect(WorkspaceFileEdits.remove(project, "f1").files.map((file) => file.id)).toEqual(["f2"]);
  });
});
