import type { PluginDiagnosticEntry } from "../Interfaces/PluginDiagnosticEntry";
import type { PluginDiagnosticsSource } from "../Interfaces/PluginDiagnosticsSource";

export class PluginDiagnostics
{
  private static readonly PATH_START = /(?<=^|[\s"'`(=[<:,;])(?:file:\/\/|[A-Za-z]:[\\/]|\\\\|~[\\/]|\/(?=[^\s/]))/gu;
  private static readonly PATH_END = /["'`()<>|;,\n]/u;
  private static readonly SEPARATOR = /[\\/]/u;

  static entries(source: PluginDiagnosticsSource): PluginDiagnosticEntry[]
  {
    const instances = source.instances();

    return source.snapshot().rows.map((row) => ({
      id: row.id,
      name: row.name,
      vendor: row.vendor,
      version: row.version,
      kind: row.kind,
      file: PluginDiagnostics.fileName(row.path),
      status: row.status,
      reason: row.reason === null ? null : PluginDiagnostics.withoutPaths(row.reason),
      instances: instances
        .filter((instance) => instance.pluginId === row.id)
        .map((instance) => ({
          cpuPercent: Math.round(instance.cpuPercent),
          misses: instance.misses,
          crashed: instance.crashed,
          warning: instance.warning === null ? null : PluginDiagnostics.withoutPaths(instance.warning),
        })),
    }));
  }

  // A path runs on across spaces while a later word holds a separator, so user names and private folders never survive.
  static withoutPaths(text: string): string
  {
    let result = "";
    let position = 0;

    for (const match of text.matchAll(PluginDiagnostics.PATH_START)) {
      const start = match.index;

      if (start < position) {
        continue;
      }

      const end = PluginDiagnostics.pathEnd(text, start);
      const segments = text.slice(start, end).split(PluginDiagnostics.SEPARATOR);

      result += `${text.slice(position, start)}…/${segments.at(-1) ?? ""}`;
      position = end;
    }

    return result + text.slice(position);
  }

  private static pathEnd(text: string, start: number): number
  {
    let end = start;

    while (end < text.length) {
      const char = text[end] ?? "";

      if (PluginDiagnostics.PATH_END.test(char)) {
        return end;
      }

      if (/\s/u.test(char)) {
        if (!PluginDiagnostics.continuesPath(text, end)) {
          return end;
        }
      }

      end += 1;
    }

    return end;
  }

  private static continuesPath(text: string, start: number): boolean
  {
    const remainder = text.slice(start).split(PluginDiagnostics.PATH_END)[0] ?? "";
    const separator = remainder.search(PluginDiagnostics.SEPARATOR);

    if (separator < 0) {
      return false;
    }

    const nextPath = [...remainder.matchAll(PluginDiagnostics.PATH_START)][0];

    return nextPath === undefined || nextPath.index > separator;
  }

  private static fileName(path: string): string
  {
    return path.split(/[\\/]/u).at(-1) ?? "";
  }
}
