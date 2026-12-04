import { PluginLibraryAssigner } from "@/Application/Plugins/Models/PluginLibraryAssigner";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export class WriteTracksLayerSounds
{
  static command(entries: readonly Record<string, unknown>[], id: string, layer: Record<string, unknown>, notes: string[]): ScoreCommand
  {
    const parent = String(layer["parent"]);
    const sound = WriteTracksLayerSounds.of(entries, id, parent, layer["sound"], notes);

    const articulation = typeof layer["articulation"] === "string" ? { articulation: layer["articulation"] } : {};

    return { kind: "setLayer", name: id, parent, level: typeof layer["level"] === "number" ? layer["level"] : 1, ...(sound === null ? {} : { sound }), ...articulation };
  }

  private static of(entries: readonly Record<string, unknown>[], id: string, parent: string, requested: unknown, notes: string[]): string | null
  {
    if (typeof requested !== "string" || requested === "") {
      return null;
    }

    const parentSound = entries.find((entry) => String(entry["id"]) === parent && entry["layer"] === undefined)?.["sound"];

    if (requested === parentSound) {
      return null;
    }

    if (PluginLibraryAssigner.isReference(requested)) {
      notes.push(`layer ${id}: a library sound plays on a track, not a layer; the layer plays its track ${parent}'s sound (write it as its own track to give it ${requested})`);

      return null;
    }

    return requested;
  }
}
