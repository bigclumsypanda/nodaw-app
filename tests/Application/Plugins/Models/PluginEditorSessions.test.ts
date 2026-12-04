import { describe, expect, it } from "vitest";

import { PluginEditorSessions } from "@/Application/Plugins/Models/PluginEditorSessions";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { FakePluginHost } from "@test/Fakes/FakePluginHost";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { PLUGIN_SCORE, WARM_TONE } from "@test/PluginFixtures";
import { SongScores } from "@test/SongScores";

const NEW_STATE = "e".repeat(64);

function fixture()
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const host = new FakePluginHost();

  files.createProject("Editor");
  void files.assets.pluginStates.add(WARM_TONE.stateSha256 ?? "", new Uint8Array([1]));
  files.update({ ...SongScores.with(files, PLUGIN_SCORE), pluginSounds: [WARM_TONE] }, "seed", "score");

  return { files, host, sessions: new PluginEditorSessions(host, files, 20) };
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe("PluginEditorSessions", () => {
  it("coalesces a burst of editor changes into one Undo step that Undo reverts", async () => {
    const { files, host, sessions } = fixture();
    const target = { track: "lead", target: "sound" as const };

    await sessions.openEditor(target, "lead — Test Tone");
    expect(sessions.isOpen(target)).toBe(true);

    host.live = { stateSha256: NEW_STATE, stateBase64: btoa("edited"), params: [{ id: 1, value: 0.9 }, { id: 2, value: 0.3 }], infos: [], changed: [1], stateChanged: true };

    for (let edit = 0; edit < 5; edit += 1) {
      sessions.handle({ kind: "edited", node: "track:lead" });
      await wait(5);
    }

    await wait(40);
    await sessions.settle();

    expect(host.calls.filter((call) => call.startsWith("capture:"))).toEqual(["capture:track:lead"]);
    expect(files.get().pluginSounds[0]).toMatchObject({ stateSha256: NEW_STATE, params: { "1": 0.9 } });
    expect(files.assets.pluginStates.has(NEW_STATE)).toBe(true);

    files.undo();

    expect(files.get().pluginSounds[0]).toEqual(WARM_TONE);
  });

  it("keeps the state and updates overrides for clean parameter changes; edits of a closed editor are ignored", async () => {
    const { files, host, sessions } = fixture();
    const target = { track: "lead", target: "sound" as const };

    sessions.handle({ kind: "edited", node: "track:lead" });
    await wait(40);
    expect(host.calls).toEqual([]);

    await sessions.openEditor(target, "lead");
    host.live = { stateSha256: null, stateBase64: null, params: [{ id: 1, value: 0.4 }], infos: [], changed: [1], stateChanged: false };
    sessions.handle({ kind: "edited", node: "track:lead" });
    sessions.handle({ kind: "editorClosed", node: "track:lead" });
    await sessions.settle();

    expect(sessions.isOpen(target)).toBe(false);
    expect(files.get().pluginSounds[0]).toEqual({ ...WARM_TONE, params: { ...WARM_TONE.params, "1": 0.4 } });
  });

  it("reads the state when an editor closes, keeping a change the plugin never reported", async () => {
    const { files, host, sessions } = fixture();
    const target = { track: "lead", target: "sound" as const };

    await sessions.openEditor(target, "lead");
    host.live = { stateSha256: null, stateBase64: null, params: [], infos: [], changed: [], stateChanged: false };
    await sessions.closeEditor(target);

    expect(host.calls).toContain("capture:track:lead:closing");
    expect(files.get().pluginSounds[0]).toEqual(WARM_TONE);

    await sessions.openEditor(target, "lead");
    host.live = { stateSha256: NEW_STATE, stateBase64: btoa("remapped"), params: [], infos: [], changed: [], stateChanged: true };
    sessions.handle({ kind: "editorClosed", node: "track:lead" });
    await sessions.settle();

    expect(files.get().pluginSounds[0]).toMatchObject({ stateSha256: NEW_STATE });
  });
});
