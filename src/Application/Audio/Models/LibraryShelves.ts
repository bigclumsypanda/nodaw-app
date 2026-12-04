import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

import { SoundPresetCatalog } from "../Config/SoundPresets";
import { SOUND_SHELVES } from "../Config/SoundShelvesConfig";
import type { SoundPreset } from "../Interfaces/SoundPreset";
import type { SoundShelfEntry } from "../Interfaces/SoundShelfEntry";
import type { SoundShelfItem } from "../Interfaces/SoundShelfItem";
import type { SoundShelfListing } from "../Interfaces/SoundShelfListing";
import type { SoundShelfPage } from "../Interfaces/SoundShelfPage";
import type { SoundShelfRule } from "../Interfaces/SoundShelfRule";
import type { SoundSwapSource } from "../Interfaces/SoundSwapSource";
import { SoundShelfSorter } from "./SoundShelfSorter";
import { SoundSwapModel } from "./SoundSwapModel";

export class LibraryShelves
{
  private static readonly ABOUT_LENGTH = 120;
  private static readonly SOURCES: readonly SoundSwapSource[] = ["recorded", "modelled", "gm", "synth"];

  private readonly sounds = new Map<string, SoundPreset[]>();

  constructor(presets: readonly SoundPreset[])
  {
    const ordered = [...presets].sort((left, right) => SoundPresetCatalog.tierRank(left) - SoundPresetCatalog.tierRank(right));

    for (const preset of ordered) {
      const path = SoundShelfSorter.path(preset);
      const shelf = this.sounds.get(path) ?? [];

      shelf.push(preset);
      this.sounds.set(path, shelf);
    }
  }

  shelves(): readonly SoundShelfEntry[]
  {
    return SOUND_SHELVES.map((rule) => ({ path: rule.id, title: rule.title, count: this.count(rule), note: this.contents(rule) })).filter((entry) => entry.count > 0);
  }

  summary(): readonly string[]
  {
    return this.shelves().map((entry) => `- ${entry.path} (${entry.count}): ${entry.note ?? ""}`);
  }

  browse(path: string, page: SoundShelfPage): SoundShelfListing | null
  {
    const [shelf, child, ...rest] = path.split("/");
    const rule = SOUND_SHELVES.find((candidate) => candidate.id === shelf);

    if (rule === undefined || rest.length > 0) {
      return null;
    }

    const filled = rule.children.filter((candidate) => (this.sounds.get(`${rule.id}/${candidate.id}`)?.length ?? 0) > 0);
    const only = filled.length === 1 ? filled[0] : undefined;
    const target = child ?? only?.id;

    if (target === undefined) {
      const shelves = filled.map((candidate) => {
        const sounds = this.sounds.get(`${rule.id}/${candidate.id}`) ?? [];

        return { path: `${rule.id}/${candidate.id}`, title: candidate.title, count: sounds.length, note: LibraryShelves.sources(sounds) };
      });

      return { kind: "shelves", path: rule.id, title: rule.title, shelves };
    }

    const inner = rule.children.find((candidate) => candidate.id === target);

    if (inner === undefined) {
      return null;
    }

    const sounds = this.sounds.get(`${rule.id}/${inner.id}`) ?? [];
    const shown = sounds.slice(page.offset, page.offset + page.limit);
    const next = page.offset + page.limit < sounds.length ? page.offset + page.limit : null;

    return { kind: "sounds", path: `${rule.id}/${inner.id}`, title: inner.title, total: sounds.length, offset: page.offset, sounds: shown.map((preset) => LibraryShelves.item(preset)), next };
  }

  private count(rule: SoundShelfRule): number
  {
    return rule.children.reduce((total, child) => total + (this.sounds.get(`${rule.id}/${child.id}`)?.length ?? 0), 0);
  }

  private contents(rule: SoundShelfRule): string
  {
    const all = rule.children.flatMap((child) => this.sounds.get(`${rule.id}/${child.id}`) ?? []);
    const inner = rule.children.map((child) => [child.id, this.sounds.get(`${rule.id}/${child.id}`)?.length ?? 0] as const).filter(([, count]) => count > 0);
    const shelves = inner.length > 1 ? `${inner.map(([id, count]) => `${id} ${count}`).join(", ")} · ` : "";

    return `${shelves}${LibraryShelves.sources(all)}`;
  }

  private static sources(sounds: readonly SoundPreset[]): string
  {
    const counts = new Map<SoundSwapSource, number>();

    for (const preset of sounds) {
      const source = SoundSwapModel.sourceOf(preset);

      counts.set(source, (counts.get(source) ?? 0) + 1);
    }

    return LibraryShelves.SOURCES.filter((source) => counts.has(source)).map((source) => `${counts.get(source) ?? 0} ${source}`).join(", ");
  }

  private static item(preset: SoundPreset): SoundShelfItem
  {
    const name = SoundSwapModel.nameOf(preset);
    const prefix = `${name}: `;
    const text = preset.description.startsWith(prefix) ? preset.description.slice(prefix.length) : preset.description;
    const about = text.length > LibraryShelves.ABOUT_LENGTH ? `${text.slice(0, LibraryShelves.ABOUT_LENGTH - 1)}…` : text;

    const range = preset.playableRange === undefined ? {} : { range: `${MidiPitch.toAbsolute(preset.playableRange[0])}–${MidiPitch.toAbsolute(preset.playableRange[1])}` };
    const lanes = preset.drumMap === undefined ? {} : { lanes: Object.keys(preset.drumMap) };

    return { id: preset.id, name, source: SoundSwapModel.sourceOf(preset), about, roles: preset.roles, ...range, ...lanes };
  }
}
