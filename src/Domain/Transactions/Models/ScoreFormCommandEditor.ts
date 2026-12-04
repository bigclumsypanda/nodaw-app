import { ScoreHeaderParser } from "@/Domain/Music/Score/Models/ScoreHeaderParser";
import type { ClipLine, FormEntry, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreEditResult } from "../Interfaces/ScoreEditResult";
import type { ScoreCommand } from "../Types/ScoreCommand";
import { ScoreFormAutomationShift } from "./ScoreFormAutomationShift";

export class ScoreFormCommandEditor
{
  static insertFormEntry(score: Score, command: Extract<ScoreCommand, { kind: "insertFormEntry" }>): ScoreEditResult
  {
    const entry: FormEntry = { section: command.section, variant: command.variant, bars: command.bars, occurrence: 0, line: 0 };
    const form = [...score.form];
    form.splice(command.index, 0, entry);
    ScoreHeaderParser.assignOccurrences(form);

    const inserted = form[command.index];

    if (inserted === undefined) {
      return { score, changed: [], error: "Form insertion index is out of range." };
    }

    const clips = score.clips.map((clip) => ScoreFormCommandEditor.shiftInserted(clip, inserted.section, inserted.variant, inserted.occurrence));
    const automation = ScoreFormAutomationShift.inserted(score.automation, inserted);

    return { score: { ...score, form, clips, automation }, changed: [ScoreFormCommandEditor.address(inserted)] };
  }

  static removeFormEntry(score: Score, index: number): ScoreEditResult
  {
    const entry = score.form[index];

    if (entry === undefined) {
      return { score, changed: [], error: `No form entry at index ${index}.` };
    }

    const form = score.form.filter((_, position) => position !== index);
    ScoreHeaderParser.assignOccurrences(form);

    let clips: ClipLine[] = [];

    for (const clip of score.clips) {
      if (clip.section !== entry.section || clip.variant !== entry.variant || clip.occurrence === null) {
        clips.push(clip);
        continue;
      }

      if (clip.occurrence === entry.occurrence) {
        continue;
      }

      clips.push(clip.occurrence > entry.occurrence ? { ...clip, occurrence: clip.occurrence - 1 } : clip);
    }

    let chords = score.chords;
    let sections = score.sections;

    if (!form.some((candidate) => candidate.section === entry.section)) {
      clips = clips.filter((clip) => clip.section !== entry.section);
      chords = chords.filter((line) => line.section !== entry.section);
      sections = sections.filter((section) => section.name !== entry.section);
    } else if (!form.some((candidate) => candidate.section === entry.section && candidate.variant === entry.variant)) {
      chords = chords.filter((line) => !(line.section === entry.section && line.variant === entry.variant));
    }

    const automation = ScoreFormAutomationShift.removed(score.automation, entry, !form.some((candidate) => candidate.section === entry.section));

    return { score: { ...score, form, clips, chords, sections, automation }, changed: [ScoreFormCommandEditor.address(entry)] };
  }

  static moveFormEntry(score: Score, from: number, to: number): ScoreEditResult
  {
    const entry = score.form[from];

    if (entry === undefined) {
      return { score, changed: [], error: `No form entry at index ${from}.` };
    }

    if (from === to) {
      return { score, changed: [], error: `Form entry is already at index ${to}.` };
    }

    if (ScoreFormCommandEditor.hasOverrides(score, entry.section, entry.variant)) {
      return { score, changed: [], error: ScoreFormCommandEditor.renumberError(entry.section) };
    }

    const form = [...score.form];
    form.splice(from, 1);
    form.splice(to, 0, entry);
    ScoreHeaderParser.assignOccurrences(form);

    return { score: { ...score, form }, changed: [`form@${entry.section}`] };
  }

  static setFormEntryVariant(score: Score, index: number, variant: string | null): ScoreEditResult
  {
    const entry = score.form[index];

    if (entry === undefined) {
      return { score, changed: [], error: `No form entry at index ${index}.` };
    }

    if (entry.variant === variant) {
      return { score, changed: [] };
    }

    if (ScoreFormCommandEditor.hasOverrides(score, entry.section, entry.variant) || ScoreFormCommandEditor.hasOverrides(score, entry.section, variant)) {
      return { score, changed: [], error: ScoreFormCommandEditor.renumberError(entry.section) };
    }

    const form = score.form.map((candidate, position) => (position === index ? { ...candidate, variant } : candidate));
    ScoreHeaderParser.assignOccurrences(form);

    return { score: { ...score, form }, changed: [`form@${entry.section}`] };
  }

  static renameSection(score: Score, from: string, to: string): ScoreEditResult
  {
    const known = score.form.some((entry) => entry.section === from) || score.sections.some((section) => section.name === from);

    if (!known) {
      return { score, changed: [], error: `Unknown section \`${from}\`.` };
    }

    if (from === to) {
      return { score, changed: [] };
    }

    if (score.form.some((entry) => entry.section === to) || score.sections.some((section) => section.name === to)) {
      return { score, changed: [], error: `Section \`${to}\` already exists.` };
    }

    return {
      score: {
        ...score,
        form: score.form.map((entry) => (entry.section === from ? { ...entry, section: to } : entry)),
        sections: score.sections.map((section) => (section.name === from ? { ...section, name: to } : section)),
        chords: score.chords.map((line) => (line.section === from ? { ...line, section: to } : line)),
        clips: score.clips.map((clip) => (clip.section === from ? { ...clip, section: to } : clip)),
        automation: score.automation.map((lane) => (lane.section === from ? { ...lane, section: to } : lane)),
      },
      changed: [`section@${from}`],
    };
  }

  private static shiftInserted(clip: ClipLine, section: string, variant: string | null, occurrence: number): ClipLine
  {
    if (clip.section !== section || clip.variant !== variant || clip.occurrence === null || clip.occurrence < occurrence) {
      return clip;
    }

    return { ...clip, occurrence: clip.occurrence + 1 };
  }

  private static hasOverrides(score: Score, section: string, variant: string | null): boolean
  {
    return score.clips.some((clip) => clip.section === section && clip.variant === variant && clip.occurrence !== null) || ScoreFormAutomationShift.hasOverrides(score.automation, section);
  }

  private static renumberError(section: string): string
  {
    return `Reordering \`${section}\` entries would renumber occurrence overrides; remove them first (explicit occurrence ids are still deferred).`;
  }

  private static address(entry: FormEntry): string
  {
    return `form@${entry.section}${entry.variant === null ? "" : `/${entry.variant}`}#${entry.occurrence}`;
  }
}
