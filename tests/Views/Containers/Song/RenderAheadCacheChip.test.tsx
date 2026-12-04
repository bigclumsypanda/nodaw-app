import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlaybackRenderAhead } from "@/Application/Audio/Models/PlaybackRenderAhead";
import type { RenderAheadPort, RenderAheadUsage } from "@/Application/Ports/Interfaces/RenderAheadPort";
import { RenderAheadCacheChip } from "@/Views/Containers/Song/RenderAheadCacheChip";
import { RenderAheadContext } from "@/Views/Providers/RenderAhead/render-ahead-context";

const GIB = 1024 ** 3;

describe("RenderAheadCacheChip", () => {
  it("shows the disk the prepared tracks use", async () => {
    const port = { renderAheadUsage: () => Promise.resolve({ bytes: 1.5 * GIB, projectBytes: null }) } as unknown as RenderAheadPort;
    const renderAhead = new PlaybackRenderAhead(port, () => Promise.resolve());

    render(
      <RenderAheadContext.Provider value={renderAhead}>
        <RenderAheadCacheChip />
      </RenderAheadContext.Provider>,
    );

    expect(await screen.findByTestId("render-ahead-cache")).toHaveTextContent("Prepared audio 1.5 GiB");
  });

  it("shows the open project's share of the whole and follows a clear at once", async () => {
    let usage: RenderAheadUsage = { bytes: 42 * GIB, projectBytes: 3 * GIB };
    const asked: (string | null | undefined)[] = [];

    const port = {
      renderAheadUsage: (project?: string | null) => {
        asked.push(project);

        return Promise.resolve(usage);
      },
      clearRenderAhead: () => {
        usage = { bytes: 0, projectBytes: 0 };

        return Promise.resolve(usage);
      },
    } as unknown as RenderAheadPort;

    const renderAhead = new PlaybackRenderAhead(port, () => Promise.resolve(), () => "p1");

    render(
      <RenderAheadContext.Provider value={renderAhead}>
        <RenderAheadCacheChip />
      </RenderAheadContext.Provider>,
    );

    expect(await screen.findByTestId("render-ahead-cache")).toHaveTextContent("Prepared audio 3.0 GiB / 42 GiB");
    expect(asked).toContain("p1");

    fireEvent.focus(screen.getByTestId("render-ahead-cache"));
    expect((await screen.findAllByTestId("render-ahead-cache-details"))[0]).toHaveTextContent(/This project.*3\.0 GiB.*Others.*39 GiB/u);

    await act(async () => {
      await renderAhead.store.clear();
    });

    await waitFor(() => expect(screen.getByTestId("render-ahead-cache")).toHaveTextContent("Prepared audio 0 B / 0 B"));
  });
});
