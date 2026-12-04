import { useMemo } from "react";

import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginSourcesBuilder } from "@/Application/Plugins/Models/PluginSourcesBuilder";
import { PluginTrackFreezer } from "@/Application/Plugins/Models/PluginTrackFreezer";
import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { PluginTrackActions } from "@/Views/Models/Song/Interfaces/PluginTrackActions";

export function usePluginTracks(port: PluginHostPort, files: ProjectFileService, content: () => ContentLookup, plugins: PluginCatalog, prepared: PreparedTrackLookup): PluginTrackActions
{
  return useMemo(() => {
    const freezer = new PluginTrackFreezer(port, files, (text, lookup) => {
      const score = ScoreParser.parse({ text });

      return RenderPlanCompiler.compile({
        score,
        performed: ExpansionEngine.expand(score),
        dependencies: files.current()?.dependencies ?? [],
        content: content(),
        sounds: files.assets.soundTexts(),
        projectSamples: files.assets.registeredSamples(),
        plugins: PluginSourcesBuilder.of(files.current(), files.currentSong(), plugins),
        prepared: lookup ?? null,
      });
    }, prepared);

    return {
      installed: () => plugins.installed(),
      freeze: async (track: string) => {
        await freezer.freeze(track);
      },
      unfreeze: (track: string) => freezer.unfreeze(track),
    };
  }, [content, files, plugins, port, prepared]);
}
