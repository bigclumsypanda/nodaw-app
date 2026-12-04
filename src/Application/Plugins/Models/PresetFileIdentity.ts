import type { PresetFile } from "../Types/PresetFile";

export class PresetFileIdentity
{
  static same(left: PresetFile, right: PresetFile): boolean
  {
    return left.pluginId === right.pluginId && left.location === right.location && left.loadKey === right.loadKey && left.fileStamp === right.fileStamp;
  }

  static still(current: PresetFile | undefined, measuredAs: PresetFile | undefined): boolean
  {
    if (measuredAs === undefined) {
      return true;
    }

    return current !== undefined && PresetFileIdentity.same(current, measuredAs);
  }

  static key(preset: PresetFile, pluginVersion: string): string
  {
    return [preset.pluginId, pluginVersion, preset.location ?? "", preset.loadKey ?? "", preset.fileStamp ?? ""].join("\u0000");
  }
}
