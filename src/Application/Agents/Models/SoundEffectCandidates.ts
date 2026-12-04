import type { SoundEffect } from "@/Application/SoundEffects/Interfaces/SoundEffect";
import { ProjectSoundEffects } from "@/Application/SoundEffects/Models/ProjectSoundEffects";
import { SoundEffectVariants } from "@/Application/SoundEffects/Models/SoundEffectVariants";

import type { RankedSoundCandidate } from "../Interfaces/RankedSoundCandidate";
import type { MusicToolContext } from "./MusicToolContext";

export class SoundEffectCandidates
{
  static of(context: MusicToolContext, query: { readonly role: string | null; readonly source: string | null }): RankedSoundCandidate[]
  {
    const wanted = query.source === null || query.source === "user";

    if (!wanted || (query.role !== null && query.role !== "fx")) {
      return [];
    }

    const library = context.soundEffects?.list() ?? [];
    const project = ProjectSoundEffects.missing(context.soundEffectAssets(), library);

    return [...library, ...project].flatMap((effect) => SoundEffectCandidates.candidate(effect) ?? []);
  }

  private static candidate(effect: SoundEffect): RankedSoundCandidate | null
  {
    const variants = SoundEffectVariants.references(effect);
    const first = variants[0];

    if (first === undefined) {
      return null;
    }

    const kind = effect.source.kind === "generated" ? "generated" : "synthesised";
    const others = variants.length > 1 ? `; variants ${variants.join(", ")}` : "";
    const description = `${effect.description === "" ? effect.name.replaceAll("-", " ") : effect.description} (the user's ${kind} sound effect${others})`;
    const tags = ["sound-effect", "sfx", "one-shot", kind, ...effect.name.split("-")];

    return {
      id: first,
      roles: ["fx"],
      tags,
      description,
      tier: "user",
      entry: { id: first, source: effect.source.kind === "generated" ? "sampled" : "synth", tier: "user", pack: null, oneShot: true, roles: ["fx"], tags, description, macros: [] },
    };
  }
}
