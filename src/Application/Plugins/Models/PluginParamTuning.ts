import type { PluginParamInfo } from "@/Application/Ports/Interfaces/PluginScanReport";

import type { PluginParamTuningResult } from "../Interfaces/PluginParamTuningResult";

export class PluginParamTuning
{
  static readonly MAX = 32;

  static resolve(requested: Readonly<Record<string, unknown>>, infos: readonly PluginParamInfo[]): PluginParamTuningResult
  {
    const params: Record<string, number> = {};
    const texts: Record<string, string> = {};
    const named: Array<{ request: string; id: number }> = [];
    const notApplied: Array<{ param: string; reason: string }> = [];

    for (const [request, value] of Object.entries(requested).slice(0, PluginParamTuning.MAX)) {
      const info = PluginParamTuning.find(request, infos);

      if (typeof info === "string") {
        notApplied.push({ param: request, reason: info });
        continue;
      }

      if (named.some((entry) => entry.id === info.id)) {
        notApplied.push({ param: request, reason: `\`${info.name}\` is already set in this call.` });
        continue;
      }

      if (!info.automatable || info.hidden || info.bypass === true) {
        notApplied.push({ param: request, reason: `\`${info.name}\` cannot be set (${info.bypass === true ? "the slot's off stands for the plugin's bypass" : "read-only or hidden"}).` });
        continue;
      }

      if (typeof value === "number" && Number.isFinite(value) && (value < info.min || value > info.max)) {
        notApplied.push({ param: request, reason: `\`${info.name}\` takes ${info.min}..${info.max} (the plugin's plain values); ${value} is outside.` });
        continue;
      }

      if (typeof value === "number" && Number.isFinite(value)) {
        params[String(info.id)] = value;
      } else if (typeof value === "string" && value.trim() !== "") {
        texts[String(info.id)] = value.trim().slice(0, 64);
      } else {
        notApplied.push({ param: request, reason: "A value is a number in the plugin's range or the plugin's own words (\"-18 dB\")." });
        continue;
      }

      named.push({ request, id: info.id });
    }

    for (const request of Object.keys(requested).slice(PluginParamTuning.MAX)) {
      notApplied.push({ param: request, reason: `At most ${PluginParamTuning.MAX} parameters per effect in one call.` });
    }

    return { params, texts, named, notApplied };
  }

  private static find(request: string, infos: readonly PluginParamInfo[]): PluginParamInfo | string
  {
    const id = /^\d{1,10}$/u.test(request) ? Number(request) : null;
    const byId = id === null ? undefined : infos.find((info) => info.id === id);

    if (byId !== undefined) {
      return byId;
    }

    const wanted = request.trim().toLowerCase();
    const byName = infos.filter((info) => info.name.toLowerCase() === wanted);
    const byPath = byName.length === 0 ? infos.filter((info) => `${info.module}/${info.name}`.toLowerCase() === wanted) : byName;

    if (byPath.length === 1 && byPath[0] !== undefined) {
      return byPath[0];
    }

    if (byPath.length > 1) {
      return `\`${request}\` names ${byPath.length} parameters; use one of ${byPath.map((info) => `${info.module}/${info.name} (id ${info.id})`).join(", ")}.`;
    }

    const words = wanted.split(/[^a-z0-9]+/u).filter((word) => word !== "");
    const close = infos.filter((info) => words.some((word) => info.name.toLowerCase().includes(word))).slice(0, 6);
    const hint = close.length === 0 ? "find_sounds details lists them" : `close: ${close.map((info) => `${info.name} (id ${info.id})`).join(", ")}`;

    return `The plugin has no parameter \`${request}\`; ${hint}.`;
  }
}
