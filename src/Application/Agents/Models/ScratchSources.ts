import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { ScratchSource } from "../Types/ScratchSource";
import type { MusicToolContext } from "./MusicToolContext";

export class ScratchSources
{
  private static readonly REQUEST = /\b(scratch\w*|turntabl\w*|vinyl|dj|backspin|chirps?|transformer)\b/iu;
  private static readonly ONE_SHOTS = 8;

  static asked(query: string): boolean
  {
    return ScratchSources.REQUEST.test(query);
  }

  static list(context: MusicToolContext, query: string): { readonly takes: ScratchSource[]; readonly generated: ScratchSource[]; readonly oneShots: ScratchSource[]; readonly guidance: string }
  {
    const snapshot = context.snapshot();
    const declared = snapshot.ok ? ScoreParseMemo.parse(snapshot.score).takes : [];

    const takes = (context.project()?.files ?? []).filter((file) => WorkspaceFiles.isAudio(file)).map((file) => {
      const take = declared.find((candidate) => candidate.file === file.id);

      if (take === undefined) {
        return { sample: `take:<name>`, about: `${file.name} (${file.id}): declare it first with \`take <name> = ${file.id}\`, then a stem (vocals for a phrase) and from= the phrase's second.` };
      }

      return { sample: `take:${take.name}`, about: `${file.name}: add stem= (vocals for a phrase) and from= the phrase's second.` };
    });

    const generated = [...context.sfxSources().samples].filter((name) => name.startsWith("gen-")).map((name) => ({ sample: `asset:${name}`, about: "a generated sample of this project" }));
    const words = query.replace(ScratchSources.REQUEST, " ").trim();

    const oneShots = SoundPresetCatalog.search(words, context.contentLibrary())
      .filter((preset) => preset.sample !== undefined)
      .slice(0, ScratchSources.ONE_SHOTS)
      .map((preset) => ({ sample: preset.id, about: preset.description }));

    return {
      takes,
      generated,
      oneShots,
      guidance:
        "A scratch record is short and recognisable: a vocal phrase or a word from a take's vocals is best, then a stab. Any library sound can be the record: a one-shot plays its file, another sound (the song's own stab, a brass, a piano) is played into a record with notes=c4+eb4+g4. Write the track with scratch clips naming one as sample=, from= at the phrase's start.",
    };
  }
}
