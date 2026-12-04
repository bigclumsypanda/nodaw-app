import { SAMPLED_SOUND_MACROS } from "@/Application/Audio/Config/SampledSoundMacros";
import { SOUND_PRESETS } from "@/Application/Audio/Config/SoundPresetsData";
import type { SoundArticulationForm } from "@/Application/Audio/Interfaces/SoundArticulationForm";
import type { SoundArticulations } from "@/Application/Audio/Interfaces/SoundArticulations";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import { InstrumentChainBuilder } from "@/Application/Audio/Models/InstrumentChainBuilder";
import type { InstalledInstrument } from "@/Application/Content/Interfaces/InstalledInstrument";
import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import type { ContentArticulation } from "@/Application/Ports/Interfaces/ContentPort";
import { GM_DRUM_MAP } from "@/Domain/Music/Expansion/Config/DrumLanes";

export class InstalledSoundPresetBuilder
{
  static build({ pack, instrument }: InstalledInstrument): SoundPreset
  {
    const articulations = InstalledSoundPresetBuilder.articulations({ pack, instrument });
    const chain = instrument.defaultChain !== undefined && InstrumentChainBuilder.isChain(instrument.defaultChain) ? instrument.defaultChain : null;
    const fill = InstalledSoundPresetBuilder.fillKit(instrument);

    return {
      id: InstalledSoundId.of(instrument),
      roles: instrument.roles,
      tags: [...new Set([...instrument.tags, "sampled"])],
      description: `${instrument.name}: ${instrument.description}`,
      macros: chain === null ? SAMPLED_SOUND_MACROS : { ...SAMPLED_SOUND_MACROS, ...InstrumentChainBuilder.macroBindings(chain) },
      requires: { packId: pack.id },
      instrument: fill === null ? InstalledSoundPresetBuilder.instrument(instrument) : InstalledSoundPresetBuilder.kit(fill, instrument),
      ...(instrument.tier === undefined ? {} : { tier: instrument.tier }),
      ...InstalledSoundPresetBuilder.drumMap(instrument, fill !== null),
      ...(articulations === null ? {} : { articulations }),
      ...InstalledSoundPresetBuilder.controllers(instrument),
      ...(chain === null ? {} : { chain }),
      ...(chain === null || instrument.chainGainDb === undefined ? {} : { chainGainDb: instrument.chainGainDb }),
      ...(instrument.playableRange === undefined ? {} : { playableRange: instrument.playableRange }),
      ...(instrument.tuning === undefined ? {} : { tuning: instrument.tuning }),
      ...(instrument.sample === undefined ? {} : { sample: `${pack.id}/${instrument.sample}` }),
    };
  }

  private static fillKit(instrument: InstalledInstrument["instrument"]): SoundPreset | null
  {
    const id = instrument.fillKit;

    if (id === undefined || instrument.drumMap === undefined) {
      return null;
    }

    return SOUND_PRESETS.find((preset) => preset.id === id && preset.instrument.kind === "drum") ?? null;
  }

  private static kit(fill: SoundPreset, instrument: InstalledInstrument["instrument"]): SoundPreset["instrument"]
  {
    const notes = [...new Set(Object.values(instrument.drumMap ?? {}).flatMap((entry) => entry.notes))].sort((left, right) => left - right);

    return { kind: "kit", gainDb: fill.instrument.gainDb, params: { synth: fill.instrument.params, samples: { path: "", notes, gainDb: instrument.gainDb - fill.instrument.gainDb } } };
  }

  private static drumMap(instrument: InstalledInstrument["instrument"], filled: boolean): Pick<SoundPreset, "drumMap">
  {
    if (instrument.drumMap === undefined) {
      return {};
    }

    return { drumMap: filled ? { ...GM_DRUM_MAP, ...instrument.drumMap } : instrument.drumMap };
  }

  private static controllers(instrument: InstalledInstrument["instrument"]): Pick<SoundPreset, "controllers">
  {
    const controllers = {
      ...(instrument.dynamicsCc === undefined ? {} : { dynamics: instrument.dynamicsCc }),
      ...(instrument.vibratoCc === undefined ? {} : { vibrato: instrument.vibratoCc }),
    };

    return Object.keys(controllers).length === 0 ? {} : { controllers };
  }

  private static instrument(instrument: InstalledInstrument["instrument"]): SoundPreset["instrument"]
  {
    if (instrument.bank === undefined) {
      return { kind: "sfizz", gainDb: 0, params: { path: "" } };
    }

    return { kind: "soundfont", gainDb: 0, params: { path: "", bank: instrument.bank, program: instrument.program ?? 0 } };
  }

  private static articulations({ pack, instrument }: InstalledInstrument): SoundArticulations | null
  {
    const declared = instrument.articulations;
    const defaultName = instrument.defaultArticulation;

    if (declared === undefined || defaultName === undefined || declared[defaultName] === undefined) {
      return null;
    }

    const forms: Record<string, SoundArticulationForm> = {};

    for (const [name, articulation] of Object.entries(declared)) {
      const form = InstalledSoundPresetBuilder.form(articulation, pack.id, instrument.gainDb);

      if (form !== null) {
        forms[name] = form;
      }
    }

    return { defaultName, forms };
  }

  private static form(articulation: ContentArticulation, packId: string, instrumentGainDb: number): SoundArticulationForm | null
  {
    const form: SoundArticulationForm = {
      layer: articulation.path === undefined ? null : { path: `${packId}/${articulation.path}`, gainDb: articulation.gainDb ?? instrumentGainDb },
      keyswitch: articulation.keyswitch ?? null,
      cc: articulation.cc === undefined ? null : { controller: articulation.cc.controller, value: articulation.cc.value },
    };

    return form.layer === null && form.keyswitch === null && form.cc === null ? null : form;
  }
}
