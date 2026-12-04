import { useEffect, useMemo } from "react";

import type { PluginLibraryRepositoryLike } from "@/Application/Plugins/Interfaces/PluginLibraryRepositoryLike";
import type { PluginRepositoryLike } from "@/Application/Plugins/Interfaces/PluginRepositoryLike";
import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";
import { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import { PluginArticulationEditor } from "@/Application/Plugins/Models/PluginArticulationEditor";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginEditorSessions } from "@/Application/Plugins/Models/PluginEditorSessions";
import { PluginExpressionEditor } from "@/Application/Plugins/Models/PluginExpressionEditor";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginLibraryCapture } from "@/Application/Plugins/Models/PluginLibraryCapture";
import { PluginManager } from "@/Application/Plugins/Models/PluginManager";
import { PluginParameterEditor } from "@/Application/Plugins/Models/PluginParameterEditor";
import { PluginSoundInspector } from "@/Application/Plugins/Models/PluginSoundInspector";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import { PluginSoundNamer } from "@/Application/Plugins/Models/PluginSoundNamer";
import { PluginSoundSummaries } from "@/Application/Plugins/Models/PluginSoundSummaries";
import { PluginTelemetryStore } from "@/Application/Plugins/Models/PluginTelemetryStore";
import { PluginTrackAssigner } from "@/Application/Plugins/Models/PluginTrackAssigner";
import { PresetFingerprinter } from "@/Application/Plugins/Models/PresetFingerprinter";
import { SfizzSoundImporter } from "@/Application/Plugins/Models/SfizzSoundImporter";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

export function usePluginServices(bridge: NativeBridge, storage: {
  readonly repository: PluginRepositoryLike | null;
  readonly library: PluginLibraryRepositoryLike | null;
  readonly preferences: Pick<PreferencesService, "getPlugins" | "setPlugins"> | null;
}, files: ProjectFileService): PluginServices
{
  const { repository, preferences } = storage;
  const libraryRepository = storage.library;

  const services = useMemo(() => {
    const index = new PluginIndex();
    const catalog = new PluginCatalog();
    const library = new PluginSoundLibrary(libraryRepository, bridge);
    const measuring = new PresetFingerprinter(index, bridge, repository);
    const manager = new PluginManager({ index, catalog, host: bridge, measuring }, preferences, repository);
    const articulations = new PluginArticulationEditor({ host: bridge, catalog, library }, files);
    const parameters = new PluginParameterEditor(new PluginSoundInspector(index, bridge), files);

    return {
      catalog,
      index,
      host: bridge,
      measuring,
      manager,
      editors: new PluginEditorSessions(bridge, files),
      parameters,
      summaries: new PluginSoundSummaries(parameters),
      telemetry: new PluginTelemetryStore(),
      presets: new PluginTrackAssigner({ index, catalog, host: bridge, library }, files),
      naming: new PluginSoundNamer(files),
      expression: new PluginExpressionEditor(files),
      library,
      articulations,
      capture: new PluginLibraryCapture({ host: bridge, articulations, library }),
      installer: new FreePluginInstaller(bridge, () => manager.refresh()),
      sfizz: new SfizzSoundImporter({ index, host: bridge, library }),
    };
  }, [bridge, files, preferences, repository, libraryRepository]);

  useEffect(() => {
    const { manager, editors, telemetry, measuring: fingerprinter } = services;
    const warn = (error: unknown): void => console.warn("[nodaw] plugins", error);
    let active = true;
    const stops: (() => void)[] = [];

    const keep = (stop: () => void): void => {
      if (active) {
        stops.push(stop);
      } else {
        stop();
      }
    };

    files.setPluginProvider(() => services.catalog.installed());
    files.assets.pluginStates.setRegistrar({ register: (states, replace) => bridge.registerPluginStates(states, replace) });

    bridge
      .listenForPluginEvents((event) => {
        if (event.kind === "scanProgress") {
          manager.progress(event.done, event.total);
        } else if (event.kind === "sfzProgress") {
          services.sfizz.handle(event);
        } else if (event.kind === "edited" || event.kind === "editorClosed") {
          editors.handle(event);
        }
      })
      .then(keep)
      .catch(warn);

    bridge
      .listenForPluginInstallProgress((progress) => services.installer.progress(progress))
      .then(keep)
      .catch(warn);

    bridge
      .listenForEngineTelemetry((engine) => {
        telemetry.update(engine.plugins);
        fingerprinter.setPlaying(engine.playing);
      })
      .then(keep)
      .catch(warn);

    void services.library.load().catch(warn);

    void (async (): Promise<void> => {
      await manager.start().catch(warn);

      if (active) {
        await fingerprinter.run().catch(warn);
      }
    })();

    return () => {
      active = false;
      fingerprinter.stop();
      stops.forEach((stop) => stop());
      files.assets.pluginStates.setRegistrar(null);
    };
  }, [bridge, files, repository, services]);

  return services;
}
