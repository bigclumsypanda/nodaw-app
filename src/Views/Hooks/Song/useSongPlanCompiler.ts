import { useCallback, useMemo } from "react";

import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SongMixCompiler } from "@/Application/Songs/Models/SongMixCompiler";
import { SongsExporter } from "@/Application/Songs/Models/SongsExporter";
import { SongTagsBuilder } from "@/Application/Songs/Models/SongTagsBuilder";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

export function useSongPlanCompiler(
  files: ProjectFileService,
  content: () => ContentCatalog,
  plugins: PluginCatalog,
  stems: StemMeasurementStore,
  takes: TakeClipPreparer,
  analysis: AnalysisPort,
  prepared: PreparedTrackLookup,
): { readonly compileSong: (song: ProjectSong) => RenderPlan | null; readonly songsExporter: SongsExporter }
{
  const preferences = usePreferences();
  const songTags = useMemo(() => new SongTagsBuilder(() => preferences.getAuthorship()), [preferences]);
  const compiler = useMemo(() => new SongMixCompiler({ projectFiles: files, content, plugins, stems, takes, prepared }), [content, files, plugins, prepared, stems, takes]);
  const songsExporter = useMemo(() => new SongsExporter({ projectFiles: files, compiler, analysis, catalog: content, tags: songTags }), [analysis, compiler, content, files, songTags]);

  const compileSong = useCallback((song: ProjectSong) => {
    try {
      return compiler.compile(song).plan;
    } catch {
      return null;
    }
  }, [compiler]);

  return { compileSong, songsExporter };
}
