import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { FX_CHAIN_PRESETS } from "@/Application/Audio/Config/FxChainPresetsConfig";
import { FxChainPresets } from "@/Application/Audio/Models/FxChainPresets";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreFxParser } from "@/Domain/Music/Score/Models/ScoreFxParser";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function fixture()
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Effects");
  files.update(SongScores.with(files, EXAMPLE_SCORE), "seed", "test");

  const tools = AgentToolSetFactory.create({ projectFiles: files });
  const call = (name: string, input: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.handle(input, { contextKey: "test", isCurrent: () => true });

  return { files, call };
}

describe("set_effects", () => {
  it("writes a preset with a tuned effect as one Undo step, appends, reports what does not apply and removes", async () => {
    const { files, call } = fixture();

    const first = await call("set_effects", {
      revision: files.scores.revision,
      chains: [{ track: "lead", preset: "vocal-bright", effects: [{ kind: "delay", note: "1/4.", pingpong: true, params: { mix: 0.15 } }] }, {
        track: "pad",
        effects: [{ kind: "comp", params: { ratio: 40 } }],
      }],
    });

    expect(first.ok).toBe(true);
    const presetHead = FX_CHAIN_PRESETS["vocal-bright"]!.chain.split(" | delay")[0] ?? "";

    expect(files.activeSong().score).toContain(`fx lead = ${presetHead} | delay 1/4. pingpong mix=0.15\n`);
    expect(first.ok ? JSON.stringify(first.data) : "").toContain("`ratio` lies within 1..20");
    expect(files.activeSong().score).not.toContain("fx pad");

    const appended = await call("set_effects", {
      revision: files.scores.revision,
      chains: [{ track: "lead", mode: "append", effects: [{ kind: "width", params: { width: 1.2 } }] }, { track: "lead", mode: "append", effects: [{ kind: "limit", params: { ceiling: -2 } }] }],
    });

    const outline = await call("get_song", {});

    expect(appended.ok).toBe(true);
    expect(files.activeSong().score).toContain("delay 1/4. pingpong mix=0.15 | width width=1.2 | limit ceiling=-2\n");
    expect(outline.ok ? JSON.stringify(outline.data) : "").toContain("lead = eq 300:-2");

    files.undo();
    expect(files.activeSong().score).not.toContain("limit ceiling=-2");

    await call("set_effects", { revision: files.scores.revision, chains: [{ track: "lead", remove: true }] });
    expect(files.activeSong().score).not.toContain("fx lead");
  });

  it("keeps every preset a valid chain in canonical text", () => {
    for (const [name, preset] of Object.entries(FX_CHAIN_PRESETS)) {
      expect(ScoreFxParser.print({ target: "x", slots: FxChainPresets.slots(name) }), name).toBe(`fx x = ${preset.chain}`);
    }
  });
});
