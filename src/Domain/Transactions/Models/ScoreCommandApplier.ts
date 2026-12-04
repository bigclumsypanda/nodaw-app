import { MacroActivity } from "@/Domain/Music/Expansion/Models/MacroActivity";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "../Types/ScoreCommand";
import { ScoreAutomationCommandEditor } from "./ScoreAutomationCommandEditor";
import { ScoreClipCommandEditor } from "./ScoreClipCommandEditor";
import { ScoreClipNotesEditor } from "./ScoreClipNotesEditor";
import { ScoreCommandValidator } from "./ScoreCommandValidator";
import { ScoreFormCommandEditor } from "./ScoreFormCommandEditor";
import { ScoreFreezeEditor } from "./ScoreFreezeEditor";
import { ScoreFxCommandEditor } from "./ScoreFxCommandEditor";
import { ScoreGearCommandEditor } from "./ScoreGearCommandEditor";
import { ScoreHeaderCommandEditor } from "./ScoreHeaderCommandEditor";
import { ScoreMixCommandEditor } from "./ScoreMixCommandEditor";
import { ScorePatchCommandEditor } from "./ScorePatchCommandEditor";
import { ScorePluginCommandEditor } from "./ScorePluginCommandEditor";
import { ScoreStructureCommandEditor } from "./ScoreStructureCommandEditor";
import { ScoreTakeCommandEditor } from "./ScoreTakeCommandEditor";
import { ScoreTrackDuplicator } from "./ScoreTrackDuplicator";

export class ScoreCommandApplier
{
  static apply(score: Score, command: ScoreCommand): { score: Score; changed: string[]; inactiveMacros: string[]; error?: string }
  {
    const invalid = ScoreCommandValidator.validate(score, command);

    if (invalid !== null) {
      return { score, changed: [], inactiveMacros: [], error: invalid };
    }

    const result = ScoreCommandApplier.dispatch(score, command);

    if (result.error !== undefined) {
      return { score, changed: [], inactiveMacros: [], error: result.error };
    }

    return { ...result, inactiveMacros: ScoreCommandApplier.inactiveMacros(result.score) };
  }

  private static dispatch(score: Score, command: ScoreCommand): { score: Score; changed: string[]; inactiveMacros: string[]; error?: string }
  {
    const empty = { inactiveMacros: [] as string[] };

    switch (command.kind) {
      case "setClip": {
        const result = ScoreClipCommandEditor.setClip(score, command.address, command.patch);

        return { ...empty, ...result };
      }

      case "removeClip": {
        const result = ScoreClipCommandEditor.removeClip(score, command.address);

        return { ...empty, ...result };
      }

      case "clearClips": {
        return { ...empty, ...ScoreClipCommandEditor.clearClips(score, command.track, command.section) };
      }

      case "freezeClip": {
        return { ...empty, ...ScoreFreezeEditor.freeze(score, command.address) };
      }

      case "editClipNotes": {
        return { ...empty, ...ScoreClipNotesEditor.edit(score, command.address, command.notes, command.provenance) };
      }

      case "setChords": {
        const result = ScoreStructureCommandEditor.setChords(score, command.section, command.variant, command.symbols);

        return { ...empty, ...result };
      }

      case "setTrack": {
        const result = ScoreStructureCommandEditor.setTrack(score, command);

        return { ...empty, ...result };
      }

      case "removeTrack": {
        const result = ScoreStructureCommandEditor.removeTrack(score, command.track);

        return { ...empty, ...result };
      }

      case "duplicateTrack": {
        return { ...empty, ...ScoreTrackDuplicator.duplicate(score, command.track, command.as) };
      }

      case "moveTrack": {
        const result = ScoreStructureCommandEditor.moveTrack(score, command.from, command.to);

        return { ...empty, ...result };
      }

      case "setLayer": {
        const result = ScoreStructureCommandEditor.setLayer(score, command);

        return { ...empty, ...result };
      }

      case "removeLayer": {
        const result = ScoreStructureCommandEditor.removeLayer(score, command.name);

        return { ...empty, ...result };
      }

      case "moveLayer": {
        const result = ScoreStructureCommandEditor.moveLayer(score, command.from, command.to);

        return { ...empty, ...result };
      }

      case "setPatch": {
        const result = ScorePatchCommandEditor.setPatch(score, command.name, command.text);

        return { ...empty, ...result };
      }

      case "removePatch": {
        const result = ScorePatchCommandEditor.removePatch(score, command.name);

        return { ...empty, ...result };
      }

      case "setPlugin": {
        const result = ScorePluginCommandEditor.setPlugin(score, command.slug, command.id);

        return { ...empty, ...result };
      }

      case "removePlugin": {
        const result = ScorePluginCommandEditor.removePlugin(score, command.slug);

        return { ...empty, ...result };
      }

      case "setGear": {
        const result = ScoreGearCommandEditor.setGear(score, command.gear, command.alias, command.asset);

        return { ...empty, ...result };
      }

      case "removeGear": {
        const result = ScoreGearCommandEditor.removeGear(score, command.gear, command.alias);

        return { ...empty, ...result };
      }

      case "setTake": {
        const result = ScoreTakeCommandEditor.setTake(score, command);

        return { ...empty, ...result };
      }

      case "removeTake": {
        const result = ScoreTakeCommandEditor.removeTake(score, command.name);

        return { ...empty, ...result };
      }

      case "setMacro": {
        const result = ScoreStructureCommandEditor.setMacro(score, command);

        return { ...empty, ...result };
      }

      case "removeMacro": {
        const result = ScoreStructureCommandEditor.removeMacro(score, command.track, command.name);

        return { ...empty, ...result };
      }

      case "setFormBars": {
        const result = ScoreStructureCommandEditor.setFormBars(score, command.section, command.variant, command.occurrence, command.bars);

        return { ...empty, ...result };
      }

      case "insertFormEntry": {
        return { ...empty, ...ScoreFormCommandEditor.insertFormEntry(score, command) };
      }

      case "removeFormEntry": {
        return { ...empty, ...ScoreFormCommandEditor.removeFormEntry(score, command.index) };
      }

      case "moveFormEntry": {
        return { ...empty, ...ScoreFormCommandEditor.moveFormEntry(score, command.from, command.to) };
      }

      case "setFormEntryVariant": {
        return { ...empty, ...ScoreFormCommandEditor.setFormEntryVariant(score, command.index, command.variant) };
      }

      case "renameSection": {
        return { ...empty, ...ScoreFormCommandEditor.renameSection(score, command.from, command.to) };
      }

      case "setHeader": {
        return { ...empty, ...ScoreHeaderCommandEditor.setHeader(score, command) };
      }

      case "setSection": {
        return { ...empty, ...ScoreHeaderCommandEditor.setSection(score, command) };
      }

      case "setMix": {
        return { ...empty, ...ScoreMixCommandEditor.setMix(score, command) };
      }

      case "adjustMix": {
        return { ...empty, ...ScoreMixCommandEditor.adjustMix(score, command) };
      }

      case "removeMix": {
        return { ...empty, ...ScoreMixCommandEditor.removeMix(score, command.track) };
      }

      case "setMaster": {
        return { ...empty, ...ScoreMixCommandEditor.setMaster(score, command.params) };
      }

      case "setReference": {
        return { ...empty, ...ScoreMixCommandEditor.setReference(score, command.reference) };
      }

      case "setAutomation": {
        return { ...empty, ...ScoreAutomationCommandEditor.setAutomation(score, command) };
      }

      case "removeAutomation": {
        return { ...empty, ...ScoreAutomationCommandEditor.removeAutomation(score, command) };
      }

      case "setEffects": {
        return { ...empty, ...ScoreFxCommandEditor.setEffects(score, command) };
      }

      case "removeEffects": {
        return { ...empty, ...ScoreFxCommandEditor.removeEffects(score, command) };
      }
    }
  }

  static inactiveMacros(score: Score): string[]
  {
    return MacroActivity.inactive(score);
  }
}
