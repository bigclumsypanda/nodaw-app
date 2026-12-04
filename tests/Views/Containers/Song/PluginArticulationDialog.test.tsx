import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PluginArticulationEditor } from "@/Application/Plugins/Models/PluginArticulationEditor";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { PluginArticulationDialog } from "@/Views/Containers/Song/PluginArticulationDialog";
import { FakePluginHost } from "@test/Fakes/FakePluginHost";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { TONE_PLUGIN, WARM_TONE } from "@test/PluginFixtures";

const SOUND = { ...WARM_TONE, stateSha256: null };

const BANK = `//! g="Example/Guitar"
Bank * * Guitar
//! o=note:24
1 sustain
//! o=note-hold:25,90
2 Palm Mute
//! o=note:26
3 chug
`;

function fixture()
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const host = new FakePluginHost();
  const catalog = new PluginCatalog();
  const library = new PluginSoundLibrary(null, host);

  catalog.replace([TONE_PLUGIN]);
  files.createProject("Articulations");
  files.update({ ...files.get(), pluginSounds: [SOUND] }, "seed", "plugin-sound");

  const editor = new PluginArticulationEditor({ host, catalog, library }, files);

  render(<PluginArticulationDialog editor={editor} pluginName="Test Tone" sound={SOUND} track="lead" />);

  return { files, host, library };
}

describe("PluginArticulationDialog", () => {
  it("imports a Reaticulate bank, names what it could not match, and saves the map as one Undo step", async () => {
    const { files, library } = fixture();

    fireEvent.click(screen.getByTestId("plugin-articulations"));

    await act(async () => {
      fireEvent.change(screen.getByTestId("plugin-articulations-file"), { target: { files: [new File([BANK], "guitar.reabank")] } });
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByTestId("plugin-articulations-notice")).toHaveTextContent("Not matched to a NoDAW name: chug"));
    expect(screen.getByTestId("articulation-row-sustain")).toBeInTheDocument();
    expect(screen.getByTestId("articulation-row-palm-mute")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("plugin-articulations-default"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("plugin-articulations-save"));
      await Promise.resolve();
    });

    const saved = files.get().pluginSounds[0]?.articulations;

    expect(Object.keys(saved?.articulations ?? {})).toEqual(["sustain", "palm-mute"]);
    expect(saved?.articulations["palm-mute"]?.outputs).toEqual([{ type: "note", key: 25, velocity: 90, channel: 0, hold: true }]);
    expect(library.defaultMap(TONE_PLUGIN.id)).toEqual(saved);

    files.undo();

    expect(files.get().pluginSounds[0]?.articulations).toBeNull();
  });

  it("reads the plugin's own keyswitches, asking the track's running instance first", async () => {
    const { host } = fixture();

    host.keyswitches = [
      { title: "Sustain", shortTitle: "Sus", key: 24, kind: "noteOn", min: 24, max: 24 },
      { title: "Palm Mute", shortTitle: "PM", key: 25, kind: "noteOn", min: 25, max: 25 },
    ];

    fireEvent.click(screen.getByTestId("plugin-articulations"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("plugin-articulations-read"));
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByTestId("plugin-articulations-notice")).toHaveTextContent("2 articulations found"));
    expect(host.calls).toContain(`keyswitches:${TONE_PLUGIN.id}:track:lead`);
    expect(screen.getByTestId("articulation-row-palm-mute")).toBeInTheDocument();
    expect(screen.getByTestId("articulation-palm-mute-0-key")).toHaveValue("C#1");
  });
});
