// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { MissingPackActions } from "@/Views/Containers/Song/MissingPackActions";
import { ContentProvider } from "@/Views/Providers/Content/ContentProvider";
import { I18nInitializer } from "@/Views/Translations";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";

const MISSING: RenderPlanWarning = { kind: "soundSubstitution", track: "sax", requested: "sfz/indexed-sax/tenor", resolved: "synth/saw-lead", reason: "missing-pack", message: "Missing pack." };

describe("MissingPackActions", () => {
  it("installs the indexed pack a missing-pack warning names", async () => {
    await I18nInitializer.apply("en");

    const bridge = new MockNativeBridge();

    bridge.mockContentIndex = { format: { id: "nodaw/content-index", version: 1 }, packs: [contentIndexPackFixture()] };

    render(
      <ContentProvider bridge={bridge}>
        <MissingPackActions warnings={[MISSING, { ...MISSING, track: "other" }]} />
      </ContentProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Install Indexed Saxophones" }));

    await waitFor(() => expect(bridge.calls.filter((call) => call === "download")).toHaveLength(1));
  });
});
