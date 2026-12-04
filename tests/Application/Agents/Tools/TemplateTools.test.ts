import { describe, expect, it } from "vitest";

import { STYLE_CARDS } from "@/Application/Agents/Config/StyleCardsData";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ContentOfferChannel } from "@/Application/Content/Models/ContentOfferChannel";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function fixture(seedScore?: string): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Template");

  if (seedScore !== undefined) {
    service.update(SongScores.with(service, seedScore), "seed", "test");
  }

  return service;
}

async function call(service: ProjectFileService, name: string, input: Record<string, unknown>)
{
  const tool = AgentToolSetFactory.create({ projectFiles: service }).find((entry) => entry.name === name);

  if (tool === undefined) {
    throw new Error(`missing tool ${name}`);
  }

  return tool.handle(input, { contextKey: "test", isCurrent: () => true });
}

describe("make_template", () => {
  it("offers the packs the applied card plays and names them in its result", async () => {
    const service = fixture();
    const offers = new ContentOfferChannel();
    const offered: string[] = [];
    const content = new ContentCatalog([], { index: [contentIndexPackFixture({ id: "mtg-sax" }), contentIndexPackFixture({ id: "naked-drums" })], notOffered: [], disabled: [] });

    offers.subscribe((card) => offered.push(card));

    const tool = AgentToolSetFactory.create({ projectFiles: service, content: () => content, contentOffers: offers }).find((entry) => entry.name === "make_template");
    const outcome = await tool?.handle({ card: "jazz-trio" }, { contextKey: "test", isCurrent: () => true });

    expect(offered).toEqual(["jazz-trio"]);
    expect(outcome?.ok ? outcome.data : null).toMatchObject({ recommendedPacks: [{ pack: "mtg-sax", license: "CC-BY-4.0", downloadMb: 100 }] });
  });

  it("writes a card skeleton into an empty project in one step", async () => {
    const service = fixture();
    const outcome = await call(service, "make_template", { card: "synthwave" });

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);

    const score = service.activeSong().score;

    expect(score).toContain("song tempo=110 key=F:minor meter=4/4 seed=1 gen=1");
    expect(score).toContain("form intro:8 A:16 B:16 A:16 outro:8");
    expect(score).toContain("track ");
    expect(ScoreParser.parse({ text: score }).diagnostics).toHaveLength(0);

    const data = outcome.ok ? (outcome.data as { card: string; tracks: Array<{ id: string }> }) : null;

    expect(data?.card).toBe("synthwave");
    expect(data?.tracks.length).toBeGreaterThanOrEqual(3);

    service.undo();
    expect(service.activeSong().score).toBe("");
  });

  it("refuses a non-empty project without replace and replaces with it", async () => {
    const service = fixture(EXAMPLE_SCORE);
    const refused = await call(service, "make_template", { card: "ambient" });

    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.error).toContain("replace: true");

    const replaced = await call(service, "make_template", { card: "ambient", replace: true });

    expect(replaced.ok, replaced.ok ? "" : replaced.error).toBe(true);
    expect(service.activeSong().score).toContain("song tempo=60 key=G:lydian");
  });

  it("reports unknown or missing cards", async () => {
    const service = fixture();
    const unknown = await call(service, "make_template", { card: "nope" });

    expect(unknown.ok).toBe(false);
    expect(unknown.ok ? "" : unknown.error).toContain("known cards");

    const missing = await call(service, "make_template", {});

    expect(missing.ok).toBe(false);
    expect(missing.ok ? "" : missing.error).toContain("card is required");
  });

  it("applies every card skeleton and parses it", async () => {
    for (const card of STYLE_CARDS) {
      const service = fixture();
      const outcome = await call(service, "make_template", { card: card.id });

      expect(outcome.ok, `${card.id}: ${outcome.ok ? "" : outcome.error}`).toBe(true);
      expect(ScoreParser.parse({ text: service.activeSong().score }).diagnostics, card.id).toHaveLength(0);
    }
  });
});
