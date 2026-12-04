import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { SongsExportOptions } from "@/Application/Songs/Interfaces/SongsExportOptions";
import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";
import { SongsExportPanel } from "@/Views/Containers/Song/SongsExportPanel";
import { useSongsExport } from "@/Views/Providers/SongsExport/songs-export-context";
import { SongsExportProvider } from "@/Views/Providers/SongsExport/SongsExportProvider";

const SONGS = [{ id: "s1", name: "Dawn" }, { id: "s2", name: "Dusk" }, { id: "s3", name: "Night" }];

function Page({ visible }: { readonly visible: boolean })
{
  const songsExport = useSongsExport();

  if (songsExport === null) {
    return null;
  }

  return (
    <>
      <button type="button" onClick={() => songsExport.open()}>open</button>
      {visible && songsExport.request !== null && (
        <SongsExportPanel key={songsExport.request.key} preselected={songsExport.request.songIds} run={songsExport.run} songs={SONGS} onClose={songsExport.close} />
      )}
    </>
  );
}

function renderPage(exportSongs: (options: SongsExportOptions, onStep: (step: SongsExportStep) => void) => Promise<ExportSongsResult | null>)
{
  const onShow = vi.fn();

  const view = (visible: boolean) => (
    <SongsExportProvider exporter={{ export: exportSongs, cancel: vi.fn(() => Promise.resolve()) }} projectId="p1" onShow={onShow}>
      <Page visible={visible} />
    </SongsExportProvider>
  );

  const rendered = render(view(true));

  return { onShow, show: (visible: boolean) => rendered.rerender(view(visible)) };
}

describe("SongsExportPanel", () => {
  it("exports the songs left ticked and keeps the run's progress while the Songs page is left", async () => {
    let finish: (result: ExportSongsResult) => void = () => undefined;

    const exportSongs = vi.fn((_options: SongsExportOptions, onStep: (step: SongsExportStep) => void) => {
      onStep({ phase: "render", index: 1, total: 2, song: "Night" });

      return new Promise<ExportSongsResult>((resolve) => {
        finish = resolve;
      });
    });

    const page = renderPage(exportSongs);

    fireEvent.click(screen.getByText("open"));
    expect(page.onShow).toHaveBeenCalledWith("songs");
    fireEvent.click(screen.getByTestId("songs-export-song-s2"));
    fireEvent.click(screen.getByTestId("songs-export-run"));

    expect(exportSongs.mock.calls[0]?.[0]).toEqual({ songIds: ["s1", "s3"], format: "mp3", loudness: "match" });

    page.show(false);
    page.show(true);
    expect(screen.getByTestId("songs-export-progress").textContent).toContain("Night");
    expect(screen.getByTestId("songs-export-run")).toHaveProperty("disabled", true);

    finish({ folder: "/music", files: [], referenceLufs: -9.5, warnings: [] });
    expect((await screen.findByTestId("songs-export-done")).textContent).toContain("/music");
  });

  it("ticks only the songs it was opened for (a song's own Export…) and takes the format and loudness chosen", () => {
    const start = vi.fn();
    const run = { running: false, step: null, result: null, error: null, start, cancel: vi.fn() };

    render(<SongsExportPanel preselected={["s2"]} run={run} songs={SONGS} onClose={() => undefined} />);

    fireEvent.click(screen.getByTestId("songs-export-format-flac"));
    fireEvent.click(screen.getByTestId("songs-export-loudness-own"));
    fireEvent.click(screen.getByTestId("songs-export-run"));

    expect(start).toHaveBeenCalledWith({ songIds: ["s2"], format: "flac", loudness: "own" });
  });

  it("offers nothing to export without a ticked song", () => {
    const run = { running: false, step: null, result: null, error: null, start: vi.fn(), cancel: vi.fn() };

    render(<SongsExportPanel run={run} songs={SONGS.slice(0, 1)} onClose={() => undefined} />);

    fireEvent.click(screen.getByTestId("songs-export-song-s1"));
    expect(screen.getByTestId("songs-export-run")).toHaveProperty("disabled", true);
  });
});
