import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";

export class PluginParamKinds
{
  private static readonly ON_OFF = new Set(["on", "off", "enabled", "disabled", "yes", "no", "true", "false"]);

  static isSwitch(param: PluginControl): boolean
  {
    if (param.steps === 1) {
      return true;
    }

    const words = [...(param.range ?? []), param.text ?? ""].map((word) => word.trim().toLowerCase()).filter((word) => word !== "");
    const onOff = words.length > 0 && words.every((word) => PluginParamKinds.ON_OFF.has(word));

    return onOff && param.min === 0 && param.max === 1;
  }
}
