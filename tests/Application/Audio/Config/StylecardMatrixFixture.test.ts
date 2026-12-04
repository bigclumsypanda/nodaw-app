import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { STYLE_CARDS } from "@/Application/Agents/Config/StyleCardsData";
import type { StyleCard } from "@/Application/Agents/Interfaces/StyleCard";
import type { StyleCardTemplateTrack } from "@/Application/Agents/Interfaces/StyleCardTemplateTrack";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const FIXTURE = path.resolve(__dirname, "stylecard-matrix.fixture.json");

interface MatrixEntry
{
  readonly id: string;
  readonly target: string;
  readonly plan: RenderPlan;
}

function clipFor(track: StyleCardTemplateTrack): string
{
  switch (track.role) {
    case "drums":
      return `${track.id} A "k . . . s . . . k . . . s . . ." hats="x*8"`;
    case "bass":
      return `${track.id} A line "c1 . c1 . c3 . c2 ."`;
    case "pad":
    case "keys":
      return `${track.id} A chord voicing=close "1 - - - 1 - - -"`;
    case "lead":
      return `${track.id} A melody "1 - 3 - 5 - 3 -"`;
    case "arp":
      return `${track.id} A melody "1 3 5 3 1 3 5 3"`;
    case "fx":
      return `${track.id} A notes "c3:1/1"`;
  }
}

function cardScore(card: StyleCard, target: string): string
{
  const template = card.template;
  const chords = template.chords["A"] ?? Object.values(template.chords)[0] ?? "I";

  const lines = [
    `song tempo=${template.tempo} key=${template.key} meter=${template.meter}${template.swing > 0 ? ` swing=${template.swing}` : ""} seed=1 gen=1`,
    "form A:4",
    `chords A: ${chords}`,
  ];

  for (const track of template.tracks) {
    lines.push(`track ${track.id} sound=${track.sound} role=${track.role}`);
  }

  for (const track of template.tracks) {
    lines.push(clipFor(track));
  }

  lines.push(`master target=${target}`);

  return `${lines.join("\n")}\n`;
}

describe("style-card matrix fixture", () => {
  it("matches the compiled song-card × target matrix (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const cards = STYLE_CARDS.filter((card) => card.id !== "ui-sfx-set");
    const entries: MatrixEntry[] = [];

    for (const card of cards) {
      for (const target of ["streaming", "game", "trailer"]) {
        const score = ScoreParser.parse({ text: cardScore(card, target) });
        const performed = ExpansionEngine.expand(score);
        const compiled = RenderPlanCompiler.compile({ score, performed, dependencies: [] });

        expect(compiled.warnings, `${card.id} ${target} warnings`).toEqual([]);
        entries.push({ id: card.id, target, plan: compiled.plan });
      }
    }

    expect(entries).toHaveLength(cards.length * 3);

    const expected = { songs: entries };

    if (process.env["UPDATE_PRESET_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof expected;

    expect(fixture.songs.map((entry) => `${entry.id}:${entry.target}`)).toEqual(entries.map((entry) => `${entry.id}:${entry.target}`));

    for (const [index, entry] of fixture.songs.entries()) {
      expect(entry.plan, `${entry.id}:${entry.target}`).toEqual(entries[index]?.plan);
    }
  });
});
