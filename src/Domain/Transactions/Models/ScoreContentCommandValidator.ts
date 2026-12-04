import { SCORE_LIMITS } from "@/Domain/Music/Score/Config/ScoreLimits";
import { SCORE_LINE_HEADS } from "@/Domain/Music/Score/Config/ScorePatterns";
import { ScoreLineReader } from "@/Domain/Music/Score/Models/ScoreLineReader";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreClipAddress, ScoreCommand, ScoreNote } from "../Types/ScoreCommand";
import { ScoreGearCommandValidator } from "./ScoreGearCommandValidator";
import { ScorePluginCommandValidator } from "./ScorePluginCommandValidator";
import { ScoreTakeCommandValidator } from "./ScoreTakeCommandValidator";
import { ScoreValueValidator } from "./ScoreValueValidator";

export class ScoreContentCommandValidator
{
  static setClip(command: Extract<ScoreCommand, { kind: "setClip" }>): string | null
  {
    const patch = command.patch;
    const problem = ScoreContentCommandValidator.clipAddress(command.address);

    if (problem !== null) {
      return problem;
    }

    if (patch.pattern !== undefined) {
      return ScoreValueValidator.safeText(patch.pattern, "Pattern");
    }

    if (patch.ref !== undefined && patch.ref !== null) {
      return patch.ref === "" ? "A `ref` clip needs a non-empty target." : ScoreValueValidator.safeText(patch.ref, "Reference target");
    }

    return patch.params === undefined ? null : ScoreValueValidator.clipParams(patch.params);
  }

  static clipAddress(address: ScoreClipAddress): string | null
  {
    return ScoreValueValidator.identifier(address.track, "Track name", ScoreValueValidator.TRACK_NAME)
      ?? ScoreValueValidator.identifier(address.section, "Section name", ScoreValueValidator.SECTION_NAME)
      ?? ScoreValueValidator.variant(address.variant)
      ?? (address.occurrence !== null && (!Number.isInteger(address.occurrence) || address.occurrence < 1) ? "Occurrence must be a whole number of at least 1." : null);
  }

  static clearClips(command: Extract<ScoreCommand, { kind: "clearClips" }>): string | null
  {
    const track = ScoreContentCommandValidator.trackName(command.track);

    if (track !== null || command.section === null) {
      return track;
    }

    return ScoreValueValidator.identifier(command.section, "Section name", ScoreValueValidator.SECTION_NAME);
  }

  static editClipNotes(command: Extract<ScoreCommand, { kind: "editClipNotes" }>): string | null
  {
    const address = ScoreContentCommandValidator.clipAddress(command.address);

    if (address !== null) {
      return address;
    }

    if (command.notes.length > SCORE_LIMITS.maxEditNotes) {
      return `This clip has ${command.notes.length} notes; the piano roll handles up to ${SCORE_LIMITS.maxEditNotes}. Edit the clip text or shorten the section.`;
    }

    for (const note of command.notes) {
      const problem = ScoreContentCommandValidator.scoreNote(note);

      if (problem !== null) {
        return problem;
      }
    }

    return command.provenance === undefined ? null : ScoreValueValidator.safeText(command.provenance, "Provenance");
  }

  private static scoreNote(note: ScoreNote): string | null
  {
    if (!Number.isInteger(note.midi) || note.midi < 0 || note.midi > 127) {
      return "Note pitch must be a whole MIDI number between 0 and 127.";
    }

    if (!Number.isInteger(note.onsetTick) || note.onsetTick < 0) {
      return "Note onset must be a whole non-negative tick count.";
    }

    if (!Number.isInteger(note.durationTicks) || note.durationTicks < 1) {
      return "Note duration must be a whole number of at least 1 tick.";
    }

    if (!Number.isInteger(note.velocity) || note.velocity < 1 || note.velocity > 127) {
      return "Note velocity must be a whole number between 1 and 127.";
    }

    for (const word of [note.articulation, note.technique]) {
      if (word !== undefined && word !== null && !/^[A-Za-z0-9_-]+$/u.test(word)) {
        return `Note articulation \`${word}\` must be a single word (letters, digits, \`-\` or \`_\`).`;
      }
    }

    return null;
  }

  static unreserved(name: string): string | null
  {
    return SCORE_LINE_HEADS.has(name) ? `\`${name}\` starts a score line of its own; name the track something else (e.g. \`${name}1\`).` : null;
  }

  static trackName(track: string): string | null
  {
    return ScoreValueValidator.identifier(track, "Track name", ScoreValueValidator.TRACK_NAME);
  }

  static patchReference(score: Score, sound: string | null | undefined): string | null
  {
    if (sound === null || sound === undefined || !sound.startsWith("patch/")) {
      return null;
    }

    const name = sound.slice("patch/".length);

    if (!score.patches.some((patch) => patch.name === name)) {
      return `Sound \`${sound}\` references a patch that is not declared; call set_sound with a patch first.`;
    }

    return null;
  }

  static patchName(name: string): string | null
  {
    return ScoreValueValidator.identifier(name, "Patch id", ScoreValueValidator.PATCH_NAME);
  }

  static setPatch(command: Extract<ScoreCommand, { kind: "setPatch" }>): string | null
  {
    const name = ScoreContentCommandValidator.patchName(command.name);

    if (name !== null) {
      return name;
    }

    if (command.text.length === 0 || command.text.length > 2_048 || ScoreLineReader.hasForbiddenTextChars(command.text)) {
      return "Patch text must be 1..2048 printable characters without quotes or control characters.";
    }

    return null;
  }

  static setChords(score: Score, command: Extract<ScoreCommand, { kind: "setChords" }>): string | null
  {
    const problem = ScoreValueValidator.identifier(command.section, "Section name", ScoreValueValidator.SECTION_NAME)
      ?? ScoreValueValidator.variant(command.variant);

    if (problem !== null) {
      return problem;
    }

    if (!score.form.some((entry) => entry.section === command.section && entry.variant === command.variant)) {
      return `Section \`${command.section}${command.variant === null ? "" : `/${command.variant}`}\` is not in the form; add a form entry first.`;
    }

    for (const symbol of command.symbols) {
      if (symbol.trim() === "" || ScoreValueValidator.safeText(symbol, "Chord symbol") !== null) {
        return `Chord symbol \`${symbol}\` is invalid.`;
      }
    }

    return command.symbols.length === 0 ? "Chord symbols must be a non-empty list." : null;
  }

  static setTrack(score: Score, command: Extract<ScoreCommand, { kind: "setTrack" }>): string | null
  {
    const problem = ScoreValueValidator.identifier(command.track, "Track name", ScoreValueValidator.TRACK_NAME) ?? ScoreContentCommandValidator.unreserved(command.track);

    if (problem !== null) {
      return problem;
    }

    if (command.sound !== undefined && !ScoreValueValidator.SOUND_REFERENCE.test(command.sound)) {
      return `Sound \`${command.sound}\` is not a valid sound reference.`;
    }

    const reference = ScoreTakeCommandValidator.trackTake(score, command)
      ?? ScoreContentCommandValidator.patchReference(score, command.sound)
      ?? ScorePluginCommandValidator.soundReference(score, command.sound)
      ?? ScorePluginCommandValidator.soundReference(score, command.chain)
      ?? ScoreGearCommandValidator.trackGear(score, command);

    if (reference !== null) {
      return reference;
    }

    const role = command.role === undefined ? null : ScoreValueValidator.identifier(command.role, "Role", ScoreValueValidator.SECTION_NAME);

    return role ?? ScoreValueValidator.articulation(command.articulation) ?? ScoreValueValidator.chain(command.chain);
  }

  static setLayer(score: Score, command: Extract<ScoreCommand, { kind: "setLayer" }>): string | null
  {
    const problem = ScoreValueValidator.identifier(command.name, "Layer name", ScoreValueValidator.TRACK_NAME)
      ?? ScoreContentCommandValidator.unreserved(command.name)
      ?? ScoreValueValidator.identifier(command.parent, "Layer parent", ScoreValueValidator.TRACK_NAME)
      ?? ScoreValueValidator.positiveInteger(command.level, "Layer level", 8)
      ?? (command.articulation === "" ? null : ScoreValueValidator.articulation(command.articulation));

    if (problem !== null) {
      return problem;
    }

    if (command.sound === undefined || command.sound === null) {
      return null;
    }

    return ScoreValueValidator.identifier(command.sound, "Layer sound", ScoreValueValidator.SOUND_REFERENCE)
      ?? ScoreContentCommandValidator.patchReference(score, command.sound)
      ?? ScorePluginCommandValidator.soundReference(score, command.sound);
  }
}
