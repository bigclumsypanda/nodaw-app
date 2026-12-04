import type { PluginCaptureRequest, PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { PluginSoundDetails } from "../Interfaces/PluginSoundDetails";
import { PluginControls } from "./PluginControls";
import type { PluginIndex } from "./PluginIndex";
import { PresetOrigin } from "./PresetOrigin";

export class PluginSoundInspector
{
  private static readonly MAX_PARAMS = 40;
  private readonly index: PluginIndex;
  private readonly host: Pick<PluginHostPort, "capturePluginSound">;

  constructor(index: PluginIndex, host: Pick<PluginHostPort, "capturePluginSound">)
  {
    this.index = index;
    this.host = host;
  }

  async details(reference: string, project: ProjectFile | null, filter: { readonly limit?: number; readonly query?: string } = {}): Promise<PluginSoundDetails>
  {
    const request = this.request(reference, project);
    const plugin = this.index.plugin(request.pluginId);
    const captured = await this.host.capturePluginSound(request);
    const reported = new Map(captured.params.map((param) => [param.id, param.value]));
    // Some plugins (Surge XT) apply parameters only when they next process audio: the sound's own overrides win.
    const overrides = new Map(Object.entries(request.params ?? {}).map(([id, value]) => [Number(id), value]));
    const values = new Map([...reported, ...overrides]);
    const controls = PluginControls.matching(PluginControls.ordered(captured.infos, captured.pages ?? [], values), filter.query ?? "");

    return { id: reference, plugin: plugin?.name ?? request.pluginId, params: controls.slice(0, filter.limit ?? PluginSoundInspector.MAX_PARAMS), total: controls.length };
  }

  private request(reference: string, project: ProjectFile | null): PluginCaptureRequest
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(reference);
    const sound = match === null ? undefined : project?.pluginSounds.find((entry) => entry.slug === match[1] && entry.name === match[2]);

    if (sound !== undefined) {
      return { pluginId: sound.pluginId, file: this.file(sound.pluginId), stateRef: sound.stateSha256, origin: sound.stateSha256 === null ? sound.origin : null, params: sound.params };
    }

    const preset = this.index.preset(reference);

    if (preset === undefined) {
      throw new Error(`\`${reference}\` is neither a plugin preset from find_sounds nor a plugin sound of this project.`);
    }

    return { pluginId: preset.pluginId, file: this.file(preset.pluginId), origin: PresetOrigin.of(preset), params: {} };
  }

  private file(pluginId: string): string
  {
    const plugin = this.index.plugin(pluginId);

    if (plugin === undefined || !this.index.usable(pluginId)) {
      throw new Error(`Plugin ${pluginId} is not available on this computer.`);
    }

    return plugin.path;
  }
}
