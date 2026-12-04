import { describe, expect, it } from "vitest";

import { MusicToolCompiler } from "@/Application/Agents/Models/MusicToolCompiler";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

describe("MusicToolCompiler", () => {
  it("plays the tracks playback prepared, as playback does", () => {
    const projectFiles = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    const asked: string[] = [];

    const preparedTracks = {
      mode: "always" as const,
      live: (): boolean => false,
      find: (key: string): string => {
        asked.push(key);

        return `@bounced/${key}.wav`;
      },
    };

    projectFiles.createProject("Prepared");

    const compiled = new MusicToolCompiler({ projectFiles, preparedTracks }).compile('song tempo=120\nform A:4\ntrack lead sound=synth/warm-pad role=lead\nlead A notes "c4:1/2 e4:1/2"\n');

    expect(compiled.ok).toBe(true);
    expect(asked).toHaveLength(1);
    expect(compiled.ok && compiled.plan.tracks.find((track) => track.id === "lead")?.instrument).toEqual({ kind: "stem", gainDb: 0, params: { path: `@bounced/${asked[0] ?? ""}.wav` } });
  });
});
