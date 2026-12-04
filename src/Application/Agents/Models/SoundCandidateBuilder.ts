import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";

import type { AgentSoundCandidate } from "../Interfaces/AgentSoundCandidate";
import type { SoundCandidateInput } from "../Interfaces/SoundCandidateInput";
import type { MusicToolContext } from "./MusicToolContext";
import { SoundCandidatePlans } from "./SoundCandidatePlans";

export class SoundCandidateBuilder
{
  private readonly context: MusicToolContext;

  constructor(context: MusicToolContext)
  {
    this.context = context;
  }

  async build(input: SoundCandidateInput): Promise<AgentSoundCandidate>
  {
    if (input.sound.startsWith("plugin")) {
      return this.plugin(input);
    }

    const content = this.context.contentLibrary();
    const preset = SoundPresetCatalog.available(content).find((entry) => entry.id === input.sound);

    if (preset === undefined) {
      throw new Error("not a sound here; take one from find_sounds");
    }

    const plan = SoundCandidatePlans.of({ ...input, plugin: null }, content);
    const option = SoundSwapModel.optionOf(preset, content);

    return {
      sound: input.sound,
      name: option.name,
      instrument: TrackInstrument.ofPreset(preset),
      origin: option.pack ?? option.source,
      plan,
      milliseconds: SoundCandidatePlans.milliseconds(plan),
    };
  }

  private async plugin(input: SoundCandidateInput): Promise<AgentSoundCandidate>
  {
    const plugins = this.context.plugins;
    const project = this.context.project();

    if (plugins === undefined || project === null) {
      throw new Error("plugins are not available here; take a library sound from find_sounds");
    }

    const content = this.context.contentLibrary();
    const audition = await plugins.auditionSound(input.sound, project);
    const plan = SoundCandidatePlans.of({ ...input, plugin: audition }, content);

    return {
      sound: input.sound,
      name: audition.name,
      instrument: TrackInstrument.of({ sound: input.sound, role: input.role, name: audition.name }, content),
      origin: audition.origin,
      plan,
      milliseconds: SoundCandidatePlans.milliseconds(plan),
    };
  }
}
