import type { ParsedNotes, ParsedNoteToken } from "../../Expansion/Types/ParsedNotes";
import { PLAYING_TECHNIQUES } from "../Config/PlayingTechniques";

export class NotesParser
{
  static parse(pattern: string, ticksPerWhole: number): ParsedNotes
  {
    const errors: Array<{ message: string; hint: string }> = [];
    const notes: ParsedNoteToken[] = [];
    const barTicks: number[] = [];
    let offset = 0;
    let barStart = 0;
    let lastDuration = ticksPerWhole / 4;
    const tokens = pattern.trim().split(/\s+/).filter((t) => t !== "");

    for (const token of tokens) {
      if (token === "|") {
        barTicks.push(offset - barStart);
        barStart = offset;
        continue;
      }

      const rest = NotesParser.restTicks(token, lastDuration, ticksPerWhole);

      if (rest !== null) {
        offset += rest;
        continue;
      }

      const parsed = NotesParser.parseToken(token, ticksPerWhole);

      if (parsed === null) {
        errors.push({ message: `Cannot parse note \`${token}\`.`, hint: "Write `pitch:duration`, e.g. `d4:1/4:v90`, `f4:3/8:staccato`, `d4+f4:1/2`, or place it absolutely with `d4@1/2:1/4`." });
        continue;
      }

      const tokenOffset = parsed.offsetTicks ?? offset;

      notes.push({
        pitchTokens: parsed.pitchTokens,
        offsetTicks: tokenOffset,
        durationTicks: parsed.durationTicks,
        velocity: parsed.velocity,
        articulation: parsed.articulation,
        technique: parsed.technique,
      });

      offset = tokenOffset + parsed.durationTicks;
      lastDuration = parsed.durationTicks;
    }

    barTicks.push(offset - barStart);

    return { notes, barTicks, errors };
  }

  private static parseToken(token: string, ticksPerWhole: number): (Omit<ParsedNoteToken, "offsetTicks"> & { readonly offsetTicks: number | null }) | null
  {
    const parts = token.split(":");

    if (parts.length < 2) {
      return null;
    }

    const head = parts[0] ?? "";
    const at = head.indexOf("@");
    let pitchText = head;
    let offsetTicks: number | null = null;

    if (at !== -1) {
      pitchText = head.slice(0, at);

      const offset = NotesParser.parseFraction(head.slice(at + 1), ticksPerWhole, true);

      if (offset === null || head.indexOf("@", at + 1) !== -1) {
        return null;
      }

      offsetTicks = offset;
    }

    const pitchTokens = pitchText.split("+");

    if (pitchText === "" || pitchTokens.some((pitch) => pitch === "")) {
      return null;
    }

    const duration = NotesParser.parseFraction(parts[1] ?? "", ticksPerWhole, false);

    if (duration === null) {
      return null;
    }

    let velocity: number | null = null;
    let articulation: string | null = null;
    let technique: string | null = null;

    for (const part of parts.slice(2)) {
      const vel = /^v(\d+)$/.exec(part);

      if (vel !== null) {
        velocity = Math.max(1, Math.min(127, Number(vel[1])));
        continue;
      }

      if (NotesParser.isTechnique(part) && technique === null) {
        technique = part;
        continue;
      }

      if (articulation !== null) {
        return null;
      }

      articulation = part;
    }

    return { pitchTokens, offsetTicks, durationTicks: duration, velocity, articulation, technique };
  }

  private static isTechnique(part: string): boolean
  {
    return (PLAYING_TECHNIQUES as readonly string[]).includes(part);
  }

  private static restTicks(token: string, lastDuration: number, ticksPerWhole: number): number | null
  {
    const match = /^(?:r|\.)(?::(.+))?$/u.exec(token);

    if (match === null) {
      return null;
    }

    return match[1] === undefined ? lastDuration : (NotesParser.parseFraction(match[1], ticksPerWhole, false) ?? lastDuration);
  }

  private static parseFraction(raw: string, ticksPerWhole: number, allowZero: boolean): number | null
  {
    const dotted = raw.endsWith(".");

    if (dotted) {
      raw = raw.slice(0, -1);
    }

    const frac = /^(\d+)\/(\d+)$/.exec(raw);
    let whole: number;

    if (frac !== null) {
      const num = Number(frac[1]);
      const den = Number(frac[2]);

      if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0 || num < 0 || (num === 0 && !allowZero)) {
        return null;
      }

      whole = num / den;
    } else {
      const num = Number(raw);

      if (!Number.isFinite(num) || num < 0 || (num === 0 && !allowZero)) {
        return null;
      }

      whole = num;
    }

    if (dotted) {
      whole *= 1.5;
    }

    return Math.round(whole * ticksPerWhole);
  }
}
