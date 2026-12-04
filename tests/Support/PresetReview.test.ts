import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";

import { PresetReviewSongs } from "./Bench/PresetReviewSongs";
import { ReferenceSongBench } from "./Bench/ReferenceSongBench";

const output = process.env["NODAW_PRESET_REVIEW_OUT"] ?? null;

describe("preset review", () => {
  it("compiles a phrase for every built-in preset", () => {
    const problems = PresetReviewSongs.reviewed(SoundPresetCatalog.presets).flatMap((preset) => {
      const song = ReferenceSongBench.compile({ name: PresetReviewSongs.fileName(preset), text: PresetReviewSongs.score(preset), sounds: new Map() }, ContentCatalog.EMPTY);

      return [...ReferenceSongBench.diagnostics(song), ...ReferenceSongBench.substitutions(song)];
    });

    expect(problems).toEqual([]);
  });

  it.skipIf(output === null)("writes the review scores", () => {
    const folder = output ?? "";
    const presets = PresetReviewSongs.reviewed(SoundPresetCatalog.presets);

    fs.mkdirSync(path.join(folder, "sources"), { recursive: true });

    for (const preset of presets) {
      fs.writeFileSync(path.join(folder, "sources", `${PresetReviewSongs.fileName(preset)}.nds`), PresetReviewSongs.score(preset));
    }

    const listed = presets.map((preset) => ({
      id: preset.id,
      song: PresetReviewSongs.fileName(preset),
      role: PresetReviewSongs.role(preset),
      roles: preset.roles,
      tags: preset.tags,
      description: preset.description,
      kind: preset.instrument.kind,
    }));

    fs.writeFileSync(path.join(folder, "presets.json"), `${JSON.stringify(listed, null, 2)}\n`);
  });
});
