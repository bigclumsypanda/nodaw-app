import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { STYLE_CARDS } from "@/Application/Agents/Config/StyleCardsData";
import { StyleCardTemplateWriter } from "@/Application/Agents/Models/StyleCardTemplateWriter";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { ReferenceSongBench } from "./Bench/ReferenceSongBench";

const output = process.env["NODAW_TEMPLATES_OUT"] ?? null;

describe("style card templates", () => {
  it("compile cleanly and give every track a starter clip", () => {
    const problems = STYLE_CARDS.flatMap((card) => {
      const text = StyleCardTemplateWriter.compose(card);
      const song = ReferenceSongBench.compile({ name: card.id, text, sounds: new Map() }, ContentCatalog.EMPTY);
      const score = ScoreParser.parse({ text });
      const silent = score.tracks.filter((track) => !score.clips.some((clip) => clip.track === track.name)).map((track) => `${card.id}: track ${track.name} has no clip`);

      return [...ReferenceSongBench.diagnostics(song), ...ReferenceSongBench.substitutions(song), ...silent];
    });

    expect(problems).toEqual([]);
  });

  it.skipIf(output === null)("writes the templates as scores", () => {
    fs.mkdirSync(output ?? "", { recursive: true });

    for (const card of STYLE_CARDS) {
      fs.writeFileSync(path.join(output ?? "", `${card.id}.nds`), StyleCardTemplateWriter.compose(card));
    }
  });
});
