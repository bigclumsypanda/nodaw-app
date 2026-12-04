import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { StudioSetupRunState } from "@/Application/Content/Interfaces/StudioSetupRunState";
import { StudioSetupPlanner } from "@/Application/Content/Models/StudioSetupPlanner";
import { StudioSetupPanel } from "@/Views/Containers/Content/StudioSetupPanel";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { freePluginEntryFixture } from "@test/Fakes/FreePluginEntryFixture";

const ITEMS = StudioSetupPlanner.items({
  packs: [contentIndexPackFixture({ id: "panel-core", tier: "core", name: "Core Keys" }), contentIndexPackFixture({ id: "panel-optional", tier: "optional", name: "Optional Winds" })],
  plugins: [freePluginEntryFixture({ id: "panel-free", name: "Free Reverb" }), freePluginEntryFixture({ id: "panel-eula", name: "EULA Effects", terms: "EULA applies." })],
});

function renderPanel(answered = false, run: StudioSetupRunState = { items: new Map(), running: false, stopped: false }, items = ITEMS): {
  readonly onInstall: ReturnType<typeof vi.fn>;
  readonly onSkip: ReturnType<typeof vi.fn>;
  readonly onDone: ReturnType<typeof vi.fn>;
}
{
  const onInstall = vi.fn();
  const onSkip = vi.fn();
  const onDone = vi.fn();

  render(
    <StudioSetupPanel
      answered={answered}
      freeBytes={50 * 1024 * 1024 * 1024}
      items={items}
      names={new Map()}
      projectOpen={false}
      run={run}
      onDone={onDone}
      onAbandon={vi.fn()}
      onCancel={vi.fn()}
      onInstall={onInstall}
      onOpenLicence={vi.fn()}
      onRetry={vi.fn()}
      onSkip={onSkip}
    />,
  );

  return { onInstall, onSkip, onDone };
}

describe("StudioSetupPanel", () => {
  it("installs the recommended choice in one click", () => {
    const { onInstall } = renderPanel();

    expect(screen.getByTestId("studio-setup-totals")).toHaveTextContent("2 items");
    fireEvent.click(screen.getByTestId("studio-setup-install"));

    expect(onInstall).toHaveBeenCalledWith(["pack:panel-core", "plugin:panel-free"], false);
  });

  it("asks once for the terms of a ticked item before it installs", () => {
    const { onInstall } = renderPanel();

    fireEvent.click(screen.getByRole("checkbox", { name: "EULA Effects" }));

    expect(screen.getByTestId("studio-setup-install")).toBeDisabled();
    fireEvent.click(screen.getByTestId("studio-setup-terms"));
    fireEvent.click(screen.getByTestId("studio-setup-install"));

    expect(onInstall).toHaveBeenCalledWith(["pack:panel-core", "plugin:panel-free", "plugin:panel-eula"], true);
  });

  it("ticks a whole group at once and offers Not now only until the offer is answered", () => {
    const { onInstall } = renderPanel(true);

    expect(screen.queryByTestId("studio-setup-skip")).toBeNull();
    fireEvent.click(screen.getByTestId("studio-setup-all-instruments"));
    fireEvent.click(screen.getByTestId("studio-setup-install"));

    expect(onInstall).toHaveBeenCalledWith(["pack:panel-core", "pack:panel-optional", "plugin:panel-free"], false);
  });

  it("shows the complete studio as soon as a run has installed everything, with the way back to the projects", () => {
    const done = { state: "done", done: 0, total: 0, error: null } as const;
    const { onDone } = renderPanel(true, { items: new Map([["pack:panel-core", done], ["plugin:panel-free", done]]), running: false, stopped: false }, []);

    expect(screen.getByTestId("studio-setup-complete")).toHaveTextContent("2 items installed");
    fireEvent.click(screen.getByRole("button", { name: "Go to Home" }));

    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("keeps the run on screen while an item failed", () => {
    const failed = { state: "failed", done: 0, total: 0, error: "offline" } as const;

    renderPanel(true, { items: new Map([["pack:panel-core", failed]]), running: false, stopped: false });

    expect(screen.queryByTestId("studio-setup-complete")).toBeNull();
  });
});
