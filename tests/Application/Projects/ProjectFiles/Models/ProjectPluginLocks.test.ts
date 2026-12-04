import { describe, expect, it } from "vitest";

import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import { ProjectPluginLocks } from "@/Application/Projects/ProjectFiles/Models/ProjectPluginLocks";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";

const plugin = (id: string): InstalledPlugin => ({ id, name: id, vendor: "Test", version: "1.0", format: "clap", file: `/plugins/${id}.clap`, kind: "effect" });

describe("ProjectPluginLocks", () => {
  it("locks plugins every song plays in an fx slot of a track, bus or the master and in a layer, keeping a missing one's lock", () => {
    const created = ProjectFileFactory.create({ name: "Locks" });
    const [first] = created.songs;

    const scores = [
      "song tempo=120\nform A:1\nplugin bus-comp = org.test.bus\nplugin glue = org.test.glue\ntrack lead sound=synth/warm-pad role=lead\nfx bus:drums = plugin bus-comp/default\nfx master = comp | plugin glue/default\n",
      "song tempo=120\nform A:1\nplugin pad = org.test.pad\nplugin gone = org.test.gone\nplugin unused = org.test.unused\ntrack lead sound=synth/warm-pad role=lead\nlayer air of lead level=-6 sound=plugin/pad/soft\nfx lead = plugin gone/default\n",
    ];

    const project = {
      ...created,
      songs: scores.map((score, index) => ({ ...first!, id: `s${index + 1}`, name: `Song ${index + 1}`, score })),
      plugins: [{ id: "org.test.gone", version: "0.9", vendor: "Gone", name: "Gone", format: "clap" as const }],
    };

    const locks = new ProjectPluginLocks();

    locks.setProvider(() => new Map(["org.test.bus", "org.test.glue", "org.test.pad", "org.test.unused"].map((id) => [id, plugin(id)])));

    expect(locks.reconcile(project).plugins.map((lock) => [lock.id, lock.version])).toEqual([
      ["org.test.bus", "1.0"],
      ["org.test.glue", "1.0"],
      ["org.test.gone", "0.9"],
      ["org.test.pad", "1.0"],
    ]);
  });
});
