import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { SoundShelfSorter } from "@/Application/Audio/Models/SoundShelfSorter";
import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";

export class RoleDefaultSounds
{
  private readonly content: ContentLookup;
  private readonly notes: string[] = [];

  constructor(content: ContentLookup)
  {
    this.content = content;
  }

  pick(track: string, role: unknown): string | null
  {
    if (typeof role !== "string") {
      return null;
    }

    const preset = SoundPresetCatalog.resolveWithContent(null, role, this.content).preset;

    this.notes.push(
      `${track} got the ${role} default ${preset.id} (${SoundSwapModel.sourceOf(preset)}), a placeholder: compare it with find_sounds track=${track} or browse_sounds path=${
        SoundShelfSorter.path(preset)
      }, plugins included.`,
    );

    return preset.id;
  }

  details(): Record<string, unknown>
  {
    return this.notes.length === 0 ? {} : { soundNotes: [...this.notes] };
  }
}
