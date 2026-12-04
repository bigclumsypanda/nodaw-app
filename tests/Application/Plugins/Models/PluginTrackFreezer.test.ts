import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginSourcesBuilder } from "@/Application/Plugins/Models/PluginSourcesBuilder";
import { PluginTrackFreezer } from "@/Application/Plugins/Models/PluginTrackFreezer";
import type { FrozenTrackResult } from "@/Application/Ports/Interfaces/PluginHostPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { PLUGIN_SCORE, TONE_PLUGIN, WARM_TONE } from "@test/PluginFixtures";
import { SongScores } from "@test/SongScores";

function fixture()
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const catalog = new PluginCatalog();
  let finish: (result: FrozenTrackResult) => void = () => undefined;
  const port = { freezeTrack: () => new Promise<FrozenTrackResult>((resolve) => (finish = resolve)) };

  catalog.replace([TONE_PLUGIN]);
  files.setPluginProvider(() => catalog.installed());
  files.createProject("Freeze");
  void files.assets.pluginStates.add(WARM_TONE.stateSha256 ?? "", new Uint8Array([1]));
  files.update({ ...SongScores.with(files, PLUGIN_SCORE), pluginSounds: [WARM_TONE] }, "seed", "score");

  const freezer = new PluginTrackFreezer(port, files, (text) => {
    const score = ScoreParser.parse({ text });

    return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], plugins: PluginSourcesBuilder.of(files.current(), files.currentSong(), catalog) });
  });

  return { files, freezer, finish: () => finish({ path: "@frozen/x.wav", hash: "f".repeat(64), frames: 96_000 }) };
}

describe("PluginTrackFreezer", () => {
  it("records a finished freeze as one Undo step", async () => {
    const { files, freezer, finish } = fixture();
    const pending = freezer.freeze("lead");

    finish();

    expect((await pending).hash).toBe("f".repeat(64));
    expect(files.activeSong().frozen.map((stem) => stem.track)).toEqual(["lead"]);
  });

  it("records nothing when another project or song opened or the track changed before the stem was ready", async () => {
    const switched = fixture();
    const first = switched.freezer.freeze("lead");

    switched.files.createProject("Other");
    switched.finish();

    await expect(first).rejects.toThrow("The project or its song changed");
    expect(switched.files.activeSong().frozen).toEqual([]);

    const otherSong = fixture();
    const started = otherSong.files.activeSong();
    const pending = otherSong.freezer.freeze("lead");

    otherSong.files.songs.create();
    otherSong.finish();

    await expect(pending).rejects.toThrow("The project or its song changed");
    expect(otherSong.files.get().songs.flatMap((song) => song.frozen)).toEqual([]);
    expect(otherSong.files.get().songs[0]?.id).toBe(started.id);

    const edited = fixture();
    const second = edited.freezer.freeze("lead");

    edited.files.update(SongScores.with(edited.files, PLUGIN_SCORE.replace("default=0.6", "default=0.7")), "edit", "score");
    edited.finish();

    await expect(second).rejects.toThrow("changed while it was frozen");
    expect(edited.files.activeSong().frozen).toEqual([]);
  });
});
