import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";

import type { FreePluginInstaller } from "../Models/FreePluginInstaller";
import type { PluginArticulationEditor } from "../Models/PluginArticulationEditor";
import type { PluginCatalog } from "../Models/PluginCatalog";
import type { PluginEditorSessions } from "../Models/PluginEditorSessions";
import type { PluginExpressionEditor } from "../Models/PluginExpressionEditor";
import type { PluginIndex } from "../Models/PluginIndex";
import type { PluginLibraryCapture } from "../Models/PluginLibraryCapture";
import type { PluginManager } from "../Models/PluginManager";
import type { PluginParameterEditor } from "../Models/PluginParameterEditor";
import type { PluginSoundLibrary } from "../Models/PluginSoundLibrary";
import type { PluginSoundNamer } from "../Models/PluginSoundNamer";
import type { PluginSoundSummaries } from "../Models/PluginSoundSummaries";
import type { PluginTelemetryStore } from "../Models/PluginTelemetryStore";
import type { PluginTrackAssigner } from "../Models/PluginTrackAssigner";
import type { PresetFingerprinter } from "../Models/PresetFingerprinter";
import type { SfizzSoundImporter } from "../Models/SfizzSoundImporter";

export interface PluginServices
{
  readonly catalog: PluginCatalog;
  readonly index: PluginIndex;
  readonly host: PluginHostPort;
  readonly manager: PluginManager;
  readonly editors: PluginEditorSessions;
  readonly parameters: PluginParameterEditor;
  readonly summaries: PluginSoundSummaries;
  readonly telemetry: PluginTelemetryStore;
  readonly presets: PluginTrackAssigner;
  readonly naming: PluginSoundNamer;
  readonly expression: PluginExpressionEditor;
  readonly library: PluginSoundLibrary;
  readonly articulations: PluginArticulationEditor;
  readonly capture: PluginLibraryCapture;
  readonly measuring: PresetFingerprinter;
  readonly installer: FreePluginInstaller;
  readonly sfizz: SfizzSoundImporter;
}
