import type { IndexedPreset } from "../Interfaces/IndexedPreset";

export class PresetMeasureQueue
{
  private readonly wanted: string[] = [];
  private walk: readonly IndexedPreset[] | null = null;

  prioritize(presetIds: readonly string[]): void
  {
    const fresh = presetIds.filter((id) => !this.wanted.includes(id));

    this.wanted.unshift(...fresh);
  }

  invalidate(): void
  {
    this.walk = null;
  }

  next(presets: () => readonly IndexedPreset[], byId: (id: string) => IndexedPreset | undefined, eligible: (preset: IndexedPreset, requested: boolean) => boolean): IndexedPreset | null
  {
    while (this.wanted.length > 0) {
      const preset = byId(this.wanted.shift() ?? "");

      if (preset !== undefined && eligible(preset, true)) {
        return preset;
      }
    }

    this.walk ??= PresetMeasureQueue.interleaved(presets());

    return this.walk.find((preset) => eligible(preset, false)) ?? null;
  }

  private static interleaved(presets: readonly IndexedPreset[]): IndexedPreset[]
  {
    const groups = new Map<string, IndexedPreset[]>();

    for (const preset of presets) {
      const key = `${preset.pluginId}\u0000${preset.category ?? ""}`;
      const group = groups.get(key) ?? [];

      group.push(preset);
      groups.set(key, group);
    }

    const lists = [...groups.values()];
    const longest = Math.max(0, ...lists.map((list) => list.length));
    const walk: IndexedPreset[] = [];

    for (let round = 0; round < longest; round += 1) {
      for (const list of lists) {
        const preset = list[round];

        if (preset !== undefined) {
          walk.push(preset);
        }
      }
    }

    return walk;
  }
}
