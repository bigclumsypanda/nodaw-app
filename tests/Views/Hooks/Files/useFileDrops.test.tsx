// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import type { FileDropListener } from "@/Application/Ports/Types/FileDropListener";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { useFileDrops } from "@/Views/Hooks/Files/useFileDrops";
import { I18nInitializer } from "@/Views/Translations";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { renderWithNotifications } from "@test/render-with-notifications";

const BRIEF = new TextEncoder().encode("# Brief");

function Harness(props: {
  readonly listen: (listener: FileDropListener) => Promise<() => void>;
  readonly service: WorkspaceFileService;
  readonly attach: (files: readonly File[]) => Promise<void>;
  readonly library: (path: string) => Promise<void>;
  readonly board: (files: readonly WorkspaceFile[], section: string | null) => void;
  readonly cover: (paths: readonly string[]) => void;
})
{
  const target = useFileDrops({ bridge: { listenForFileDrops: props.listen }, service: props.service, attach: props.attach, library: props.library, board: props.board, cover: props.cover });

  return (
    <div data-testid="target" data-target={target ?? "none"}>
      <div data-file-drop="files" data-testid="files" />
      <div data-file-drop="chat" data-testid="chat" />
      <div data-file-drop="library" data-testid="library" />
      <div data-file-drop="board">
        <div data-board-section="chorus" data-testid="board-cell" />
      </div>
      <div data-file-drop="cover" data-testid="cover" />
      <div data-testid="elsewhere" />
    </div>
  );
}

function setup(): {
  readonly files: ProjectFileService;
  readonly attach: Mock<(files: readonly File[]) => Promise<void>>;
  readonly library: Mock<(path: string) => Promise<void>>;
  readonly board: Mock<(files: readonly WorkspaceFile[], section: string | null) => void>;
  readonly cover: Mock<(paths: readonly string[]) => void>;
  readonly emit: FileDropListener;
}
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const attach = vi.fn<(files: readonly File[]) => Promise<void>>(() => Promise.resolve());
  const library = vi.fn<(path: string) => Promise<void>>(() => Promise.resolve());
  const board = vi.fn<(files: readonly WorkspaceFile[], section: string | null) => void>();
  const cover = vi.fn<(paths: readonly string[]) => void>();
  const listeners: FileDropListener[] = [];

  files.createProject("Drops");

  const service = new WorkspaceFileService(files, {
    pickWorkspaceFiles: () => Promise.resolve(null),
    importDroppedWorkspaceFiles: (paths) =>
      Promise.resolve({
        files: paths.filter((path) => /\.(md|png)$/u.test(path)).map((path) => ({
          name: path.split("/").at(-1) ?? path,
          mediaType: path.endsWith(".png") ? "image/png" : "text/markdown",
          size: BRIEF.length,
          sha256: (path.endsWith(".png") ? "b" : "a").repeat(64),
        })),
        rejected: paths.filter((path) => !/\.(md|png)$/u.test(path)).map((path) => `${path}: this file type is not supported`),
      }),
    importNamedWorkspaceFiles: () => Promise.resolve({ files: [], rejected: [] }),
    importWorkspaceFile: () => Promise.reject(new Error("not here")),
    readWorkspaceFile: () => Promise.resolve(BRIEF),
    exportWorkspaceFile: () => Promise.resolve(false),
    pickCoverPicture: () => Promise.resolve(null),
    coverThumbnail: () => Promise.reject(new Error("no covers here")),
  });

  renderWithNotifications(
    <Harness
      attach={attach}
      board={board}
      cover={cover}
      library={library}
      service={service}
      listen={(listener) => {
        listeners.push(listener);

        return Promise.resolve(() => listeners.splice(listeners.indexOf(listener), 1));
      }}
    />,
  );

  const emit: FileDropListener = (event) => {
    if (listeners.length === 0) {
      throw new Error("not listening yet");
    }

    act(() => listeners.forEach((listener) => listener(event)));
  };

  return { files, attach, library, board, cover, emit };
}

function pointAt(testId: string): void
{
  document.elementFromPoint = () => screen.getByTestId(testId);
}

describe("useFileDrops", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("puts files dropped on Files into the project and lights the target while dragging", async () => {
    const { files, emit } = setup();

    pointAt("files");
    await waitFor(() => emit({ type: "over", position: { x: 1, y: 1 } }));
    expect(screen.getByTestId("target")).toHaveAttribute("data-target", "files");

    emit({ type: "drop", paths: ["/home/me/brief.md", "/home/me/tool.exe"], position: { x: 1, y: 1 } });

    await waitFor(() => expect(files.get().files.map((file) => file.name)).toEqual(["brief.md"]));
    expect(screen.getByTestId("target")).toHaveAttribute("data-target", "none");
    expect(await screen.findByText(/tool\.exe: this file type is not supported/u)).toBeInTheDocument();
  });

  it("attaches files dropped on the chat, keeps them as project files, and ignores drops elsewhere", async () => {
    const { files, attach, emit } = setup();

    pointAt("elsewhere");
    await waitFor(() => emit({ type: "drop", paths: ["/home/me/brief.md"], position: { x: 1, y: 1 } }));
    expect(files.get().files).toEqual([]);

    pointAt("chat");
    emit({ type: "drop", paths: ["/home/me/brief.md"], position: { x: 1, y: 1 } });

    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
    expect(attach.mock.calls[0]?.[0]).toEqual([expect.objectContaining({ name: "brief.md", type: "text/markdown" })]);
    expect(files.get().files.map((file) => file.name)).toEqual(["brief.md"]);
  });

  it("adds files dropped on the song board to the project and hands them over with the section under the pointer", async () => {
    const { files, board, emit } = setup();

    pointAt("board-cell");
    await waitFor(() => emit({ type: "drop", paths: ["/home/me/brief.md"], position: { x: 1, y: 1 } }));

    await waitFor(() => expect(board).toHaveBeenCalledTimes(1));
    expect(board.mock.calls[0]?.[0].map((file) => file.name)).toEqual(["brief.md"]);
    expect(board.mock.calls[0]?.[1]).toBe("chorus");
    expect(files.get().files.map((file) => file.name)).toEqual(["brief.md"]);
  });

  it("makes user packs of libraries dropped on the Content page, never project files", async () => {
    const { files, library, emit } = setup();

    pointAt("library");
    await waitFor(() => emit({ type: "drop", paths: ["/home/me/Strings", "/home/me/Felt.dspreset"], position: { x: 1, y: 1 } }));

    await waitFor(() => expect(library.mock.calls).toEqual([["/home/me/Strings"], ["/home/me/Felt.dspreset"]]));
    expect(files.get().files).toEqual([]);
  });

  it("hands the first picture dropped on a cover tile to its dialog without adding it to the project, and refuses anything else", async () => {
    const { files, cover, emit } = setup();

    pointAt("cover");
    await waitFor(() => emit({ type: "drop", paths: ["/home/me/brief.md"], position: { x: 1, y: 1 } }));
    expect(await screen.findByText("A cover is a PNG, JPEG or WebP image.")).toBeInTheDocument();
    expect(files.get().files).toEqual([]);

    emit({ type: "drop", paths: ["/home/me/brief.md", "/home/me/art.png", "/home/me/other.png"], position: { x: 1, y: 1 } });

    await waitFor(() => expect(cover).toHaveBeenCalledTimes(1));
    expect(cover.mock.calls[0]?.[0]).toEqual(["/home/me/art.png"]);
    expect(files.get().files).toEqual([]);
  });
});
