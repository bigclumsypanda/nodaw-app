import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "../Types/ScoreCommand";
import { ScoreAutomationCommandEditor } from "./ScoreAutomationCommandEditor";
import { ScoreContentCommandValidator } from "./ScoreContentCommandValidator";
import { ScoreFxCommandEditor } from "./ScoreFxCommandEditor";
import { ScoreGearCommandValidator } from "./ScoreGearCommandValidator";
import { ScoreMacroCommandValidator } from "./ScoreMacroCommandValidator";
import { ScorePluginCommandValidator } from "./ScorePluginCommandValidator";
import { ScoreStructureCommandValidator } from "./ScoreStructureCommandValidator";
import { ScoreTakeCommandValidator } from "./ScoreTakeCommandValidator";
import { ScoreValueValidator } from "./ScoreValueValidator";

export class ScoreCommandValidator
{
  static validate(score: Score, command: ScoreCommand): string | null
  {
    switch (command.kind) {
      case "setClip":
        return ScoreContentCommandValidator.setClip(command);

      case "removeClip":
      case "freezeClip":
        return ScoreContentCommandValidator.clipAddress(command.address);

      case "clearClips":
        return ScoreContentCommandValidator.clearClips(command);

      case "editClipNotes":
        return ScoreContentCommandValidator.editClipNotes(command);

      case "setChords":
        return ScoreContentCommandValidator.setChords(score, command);

      case "setTrack":
        return ScoreContentCommandValidator.setTrack(score, command);

      case "setPatch":
        return ScoreContentCommandValidator.setPatch(command);

      case "removePatch":
        return ScoreContentCommandValidator.patchName(command.name);

      case "setPlugin":
        return ScorePluginCommandValidator.setPlugin(command);

      case "removePlugin":
        return ScorePluginCommandValidator.slug(command.slug);

      case "setGear":
        return ScoreGearCommandValidator.setGear(command);

      case "removeGear":
        return ScoreGearCommandValidator.alias(command.gear, command.alias);

      case "setTake":
        return ScoreTakeCommandValidator.setTake(command);

      case "removeTake":
        return ScoreTakeCommandValidator.name(command.name);

      case "removeTrack":
        return ScoreContentCommandValidator.trackName(command.track);

      case "duplicateTrack":
        return ScoreContentCommandValidator.trackName(command.track) ?? ScoreContentCommandValidator.trackName(command.as) ?? ScoreContentCommandValidator.unreserved(command.as);

      case "moveTrack":
        return ScoreStructureCommandValidator.trackIndex(score.tracks.length, command.from) ?? ScoreStructureCommandValidator.trackIndex(score.tracks.length, command.to);

      case "removeLayer":
        return ScoreContentCommandValidator.trackName(command.name);

      case "moveLayer":
        return ScoreStructureCommandValidator.layerIndex(score.layers.length, command.from) ?? ScoreStructureCommandValidator.layerIndex(score.layers.length, command.to);

      case "setLayer":
        return ScoreContentCommandValidator.setLayer(score, command);

      case "setMacro":
        return ScoreMacroCommandValidator.setMacro(score, command);

      case "removeMacro":
        return ScoreMacroCommandValidator.macroReference(score, command.track, command.name);

      case "setFormBars":
        return ScoreStructureCommandValidator.setFormBars(command);

      case "insertFormEntry":
        return ScoreStructureCommandValidator.insertFormEntry(score, command);

      case "removeFormEntry":
        return ScoreStructureCommandValidator.formEntryIndex(score, command.index);

      case "moveFormEntry":
        return ScoreStructureCommandValidator.formEntryIndex(score, command.from) ?? ScoreStructureCommandValidator.formEntryIndex(score, command.to);

      case "setFormEntryVariant":
        return ScoreStructureCommandValidator.formEntryIndex(score, command.index) ?? ScoreValueValidator.variant(command.variant);

      case "renameSection":
        return ScoreStructureCommandValidator.renameSection(command);

      case "setHeader":
        return ScoreStructureCommandValidator.setHeader(command);

      case "setSection":
        return ScoreStructureCommandValidator.setSection(command);

      case "setMix":
        return ScoreStructureCommandValidator.setMix(score, command);

      case "adjustMix":
        return ScoreStructureCommandValidator.adjustMix(score, command);

      case "removeMix":
        return ScoreStructureCommandValidator.removeMix(score, command.track);

      case "setMaster":
        return ScoreStructureCommandValidator.setMaster(command);

      case "setReference":
        return ScoreStructureCommandValidator.setReference(command);

      case "setAutomation":
        return ScoreAutomationCommandEditor.validate(score, command);

      case "removeAutomation":
        return null;

      case "setEffects":
        return ScoreFxCommandEditor.validate(score, command);

      case "removeEffects":
        return null;
    }
  }
}
