import type { PluginPresetInfo, PluginScanInfo, PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";

import { MEASURING_PLUGIN_FEATURES, MEASURING_PLUGIN_NAME_WORDS } from "../Config/PluginMeasuringTools";
import { PLUGIN_ROLE_KEYWORDS } from "../Config/PluginRoleKeywords";
import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";

export class PluginIndexBuilder
{
  static build(reports: readonly PluginScanReport[], previous: readonly IndexedPreset[] = []): { plugins: IndexedPlugin[]; presets: IndexedPreset[] }
  {
    const plugins: IndexedPlugin[] = [];
    const slugs = new Set<string>();

    for (const report of [...reports].sort((left, right) => left.path.localeCompare(right.path))) {
      if (report.plugins.length === 0 && typeof report.error === "string") {
        plugins.push({ ...PluginIndexBuilder.failedFile(report.path, report.error, slugs), bridged: report.bridge === "yabridge" });
        continue;
      }

      for (const plugin of report.plugins) {
        const known = plugins.findIndex((entry) => entry.id === plugin.id);

        if (known !== -1 && (!plugins[known]!.bridged || report.bridge === "yabridge")) {
          continue;
        }

        if (known !== -1) {
          slugs.delete(plugins[known]!.slug);
          plugins.splice(known, 1);
        }

        const slug = PluginIndexBuilder.unique(PluginIndexBuilder.alias(plugin.name), slugs);

        plugins.push({
          id: plugin.id,
          slug,
          name: plugin.name,
          vendor: plugin.vendor,
          version: plugin.version,
          format: plugin.format,
          kind: plugin.kind,
          path: report.path,
          status: plugin.error ?? "ok",
          params: plugin.params,
          features: plugin.features.map((feature) => feature.toLowerCase()),
          measuring: PluginIndexBuilder.measuring(plugin),
          bridged: report.bridge === "yabridge",
        });
      }
    }

    const measured = new Map(previous.map((preset) => [PluginIndexBuilder.locationKey(preset.pluginId, preset.location, preset.loadKey), preset]));
    const presets = plugins.flatMap((plugin) => PluginIndexBuilder.presetsOf(plugin, reports, measured));

    return { plugins, presets };
  }

  private static failedFile(path: string, error: string, slugs: Set<string>): IndexedPlugin
  {
    const name = path.split(/[\\/]/u).at(-1) ?? path;
    const slug = PluginIndexBuilder.unique(PluginIndexBuilder.alias(name.replace(/\.clap$/iu, "")), slugs);

    const format = /\.vst3$/iu.test(name) ? "vst3" : "clap";

    return {
      id: `file:${slug}`,
      slug,
      name,
      vendor: "",
      version: "",
      format,
      kind: "other",
      path,
      status: error === "" ? "failed" : error,
      params: [],
      features: [],
      measuring: false,
      bridged: false,
    };
  }

  static measuring(plugin: Pick<PluginScanInfo, "name" | "features" | "audioOutputs" | "error">): boolean
  {
    const tokens = new Set(plugin.name.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase().split(/[^a-z0-9]+/u));
    const silent = plugin.error === null && plugin.audioOutputs !== undefined && plugin.audioOutputs.length === 0;

    return silent || plugin.features.some((feature) => MEASURING_PLUGIN_FEATURES.includes(feature.toLowerCase())) || MEASURING_PLUGIN_NAME_WORDS.some((word) => tokens.has(word));
  }

  static slugify(text: string, fallback: string): string
  {
    const slug = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 48).replace(/-+$/u, "");

    return /^[a-z0-9]/u.test(slug) ? slug : fallback;
  }

  static alias(name: string): string
  {
    const slug = PluginIndexBuilder.slugify(name, "plugin").slice(0, 28).replace(/-+$/u, "");

    return /^[a-z]/u.test(slug) ? slug : `p-${slug}`.slice(0, 28);
  }

  static describe(preset: PluginPresetInfo): { category: string | null; tags: string[] }
  {
    const folders = preset.file === null ? [] : preset.file.split(/[\\/]/u).slice(-3, -1);
    const category = folders.at(-1) ?? preset.features[0] ?? null;
    const tags = [...new Set([...preset.features, ...folders].map((tag) => tag.toLowerCase()))].slice(0, 16);

    return { category, tags };
  }

  static role(category: string | null, tags: readonly string[], name: string): string | null
  {
    const tokens = new Set([category ?? "", ...tags, name].join(" ").toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token !== ""));

    for (const [role, words] of PLUGIN_ROLE_KEYWORDS) {
      if (words.some((word) => tokens.has(word))) {
        return role;
      }
    }

    return null;
  }

  private static presetsOf(plugin: IndexedPlugin, reports: readonly PluginScanReport[], measured: ReadonlyMap<string, IndexedPreset>): IndexedPreset[]
  {
    const ids = new Set<string>();

    const located = new Map<string, PluginPresetInfo>();

    // A plugin installed twice (`~/.clap` and `/usr/lib/clap`) lists the same preset files twice: keep one each.
    for (const preset of reports.flatMap((report) => report.presets)) {
      const location = `${preset.file ?? ""}\u0000${preset.key ?? ""}`;

      if (preset.pluginIds.includes(plugin.id) && !located.has(location)) {
        located.set(location, preset);
      }
    }

    const found = [...located.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([, preset]) => preset);

    if (found.length === 0 && plugin.status === "ok" && (plugin.kind === "instrument" || plugin.kind === "effect")) {
      return [PluginIndexBuilder.initial(plugin, measured)];
    }

    return found.map((preset) => {
      const { category, tags } = PluginIndexBuilder.describe(preset);
      // u-he's preset discovery on Windows names each preset by its whole path.
      const name = preset.name.split(/[\\/]/u).at(-1) ?? preset.name;
      const slug = PluginIndexBuilder.unique(PluginIndexBuilder.slugify(name, "preset"), ids);
      // Keep the load key exactly as discovery gave it: some plugins list "" for file presets.
      const key = preset.key;

      return {
        id: `plugin/${plugin.slug}/${slug}`,
        pluginId: plugin.id,
        name,
        location: preset.file,
        loadKey: key,
        fileStamp: preset.fileStamp ?? null,
        category,
        tags,
        creator: preset.creators[0] ?? null,
        description: preset.description === "" ? null : preset.description,
        role: PluginIndexBuilder.role(category, tags, name),
        ...PluginIndexBuilder.kept(measured.get(PluginIndexBuilder.locationKey(plugin.id, preset.file, key)), preset.fileStamp ?? null),
      };
    });
  }

  private static initial(plugin: IndexedPlugin, measured: ReadonlyMap<string, IndexedPreset>): IndexedPreset
  {
    return {
      id: `plugin/${plugin.slug}/default`,
      pluginId: plugin.id,
      name: "Default",
      location: null,
      loadKey: null,
      fileStamp: null,
      category: null,
      tags: ["default"],
      creator: null,
      description: `${plugin.name} as it starts`,
      role: plugin.kind === "effect" ? "fx" : PluginIndexBuilder.role(null, [], plugin.name),
      ...PluginIndexBuilder.kept(measured.get(PluginIndexBuilder.locationKey(plugin.id, null, null)), null),
    };
  }

  private static kept(previous: IndexedPreset | undefined, fileStamp: string | null): Pick<IndexedPreset, "descriptors" | "effect" | "failure">
  {
    const sameFile = previous?.fileStamp === null || previous?.fileStamp === fileStamp;
    const descriptors = sameFile ? previous?.descriptors ?? null : null;
    const effect = sameFile ? previous?.effect : undefined;

    return { descriptors, ...(effect === undefined ? {} : { effect }), ...(previous?.failure === undefined ? {} : { failure: previous.failure }) };
  }

  private static locationKey(pluginId: string, location: string | null, key: string | null): string
  {
    return `${pluginId}\u0000${location ?? ""}\u0000${key ?? ""}`;
  }

  private static unique(slug: string, taken: Set<string>): string
  {
    let candidate = slug;

    for (let index = 2; taken.has(candidate); index += 1) {
      candidate = `${slug.slice(0, 44)}-${index}`;
    }

    taken.add(candidate);

    return candidate;
  }
}
