import { describe, expect, it } from "vitest";

import { PluginTrackResolver } from "@/Application/Audio/Models/PluginTrackResolver";
import { PluginSoundNamer } from "@/Application/Plugins/Models/PluginSoundNamer";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { PLUGIN_SCORE, WARM_TONE } from "@test/PluginFixtures";
import { SongScores } from "@test/SongScores";

function seeded(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Naming");
  void service.assets.pluginStates.add(WARM_TONE.stateSha256 ?? "", new Uint8Array([1]));
  service.update({ ...SongScores.with(service, PLUGIN_SCORE), pluginSounds: [WARM_TONE] }, "seed", "test");

  return service;
}

describe("PluginSoundNamer", () => {
  it("saves the sound the track plays, its parameter macros included, so another track plays the same plan", () => {
    const service = seeded();
    const before = service.get();
    const outcome = new PluginSoundNamer(service).save({ track: "lead", target: "sound", sound: "plugin/tone/warm", name: "soft-lead", description: "soft lead" });

    expect(outcome.ok).toBe(true);

    const named = service.get().pluginSounds.find((sound) => sound.name === "soft-lead");
    const macros = ScoreParser.parse({ text: service.activeSong().score }).macros.filter((macro) => macro.track === "lead");

    expect(named?.params).toEqual({ "1": 0.6 });
    expect(service.activeSong().score).toContain("track lead sound=plugin/tone/soft-lead");
    expect(named === undefined ? null : PluginTrackResolver.params(named, [])).toEqual(named === undefined ? null : PluginTrackResolver.params(named, macros));

    service.undo();
    expect(service.activeSong().score).toBe(before.songs[0]?.score);
    expect(service.get().pluginSounds).toEqual(before.pluginSounds);
  });
});
