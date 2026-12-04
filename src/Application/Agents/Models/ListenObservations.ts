import { ChordResolver } from "@/Domain/Music/Theory/Models/ChordResolver";

import type { ListenFinding } from "../Interfaces/ListenFinding";
import type { ListenObservationInput } from "../Interfaces/ListenObservationInput";

export class ListenObservations
{
  static build(input: ListenObservationInput): ListenFinding[]
  {
    return [...ListenObservations.nonChordTones(input), ...ListenObservations.masking(input)];
  }

  static nonChordTones(input: ListenObservationInput): ListenFinding[]
  {
    const findings: ListenFinding[] = [];
    const barTicks = Math.max(1, input.score.header.meterNum * input.performed.ticksPerQuarter);
    const tonicPc = ListenObservations.tonicPc(input.score.header.keyTonic);
    const examples: string[] = [];
    let total = 0;
    let firstFrame: number | null = null;

    for (const event of input.performed.events) {
      if (event.kind !== "note" || !input.harmonyTracks.has(event.source.track)) {
        continue;
      }

      const frame = input.framesAt(event.onsetTick);

      if (frame < input.fromFrame || frame >= input.toFrame) {
        continue;
      }

      const chord = ListenObservations.chordAt(input, frame, barTicks, tonicPc);

      if (chord === null) {
        continue;
      }

      const interval = ((event.midi - chord.rootPc) % 12 + 12) % 12;

      // Extended chords store 9/11/13 as 14/17/21; compare pitch classes.
      if (chord.intervals.some((chordInterval) => chordInterval % 12 === interval)) {
        continue;
      }

      total += 1;
      firstFrame ??= frame;

      if (examples.length < 3) {
        examples.push(`${ListenObservations.intervalName(interval)} over ${chord.symbol} (${event.source.track}, pitch ${event.midi})`);
      }
    }

    if (total > 0 && firstFrame !== null) {
      findings.push({
        id: "non-chord-tones",
        class: "observation",
        location: { fromFrame: firstFrame, toFrame: firstFrame, bar: ListenObservations.barOf(input, firstFrame, barTicks) },
        evidence: `${total} non-chord tone${total === 1 ? "" : "s"}, e.g. ${examples.join("; ")}`,
        confidence: 0.6,
      });
    }

    return findings;
  }

  static masking(input: ListenObservationInput): ListenFinding[]
  {
    const notes: Array<{ track: string; pitch: number; from: number; to: number }> = [];
    const active = new Map<string, { pitch: number; from: number; track: string }>();

    for (const event of input.plan.events) {
      const kind = event.kind;

      if (kind.kind === "noteOn") {
        active.set(`${kind.track}:${kind.id}`, { pitch: kind.pitch, from: event.frame, track: kind.track });
      } else if (kind.kind === "noteOff") {
        const key = `${kind.track}:${kind.id}`;
        const started = active.get(key);

        if (started !== undefined) {
          active.delete(key);
          notes.push({ track: started.track, pitch: started.pitch, from: started.from, to: event.frame });
        }
      }
    }

    for (const [key, started] of active) {
      notes.push({ track: key.slice(0, key.lastIndexOf(":")), pitch: started.pitch, from: started.from, to: input.toFrame });
    }

    for (let left = 0; left < notes.length; left += 1) {
      for (let right = left + 1; right < notes.length; right += 1) {
        const a = notes[left]!;
        const b = notes[right]!;

        if (a.track === b.track || !input.harmonyTracks.has(a.track) || !input.harmonyTracks.has(b.track) || Math.abs(a.pitch - b.pitch) > 4) {
          continue;
        }

        const overlap = Math.min(a.to, b.to) - Math.max(a.from, b.from);

        if (overlap > 4_800 && Math.max(a.from, b.from) >= input.fromFrame && Math.min(a.to, b.to) <= input.toFrame) {
          return [{
            id: `masking:${a.track}:${b.track}`,
            class: "observation",
            location: {
              fromFrame: Math.max(a.from, b.from),
              toFrame: Math.min(a.to, b.to),
              bar: ListenObservations.barOf(input, Math.max(a.from, b.from), Math.max(1, input.score.header.meterNum * input.performed.ticksPerQuarter)),
            },
            evidence: `possible masking: ${a.track} and ${b.track} overlap within ${
              Math.abs(a.pitch - b.pitch)
            } semitones; move one by an octave or give one a sound of another register or color (find_sounds track=${b.track})`,
            confidence: 0.5,
          }];
        }
      }
    }

    return [];
  }

  static chordAt(input: ListenObservationInput, frame: number, barTicks: number, tonicPc: number): { symbol: string; rootPc: number; intervals: readonly number[] } | null
  {
    const marker = [...input.performed.markers].reverse().find((entry) => input.framesAt(entry.startTick) <= frame);

    if (marker === undefined) {
      return null;
    }

    const chords = input.score.chords.find((line) => line.section === marker.section && (line.variant ?? null) === (marker.variant ?? null));

    if (chords === undefined || chords.symbols.length === 0) {
      return null;
    }

    const sectionStart = input.framesAt(marker.startTick);
    const barFrames = Math.max(1, input.framesAt(marker.startTick + barTicks) - sectionStart);
    const barIndex = Math.floor((frame - sectionStart) / barFrames);
    const symbol = chords.symbols[barIndex % chords.symbols.length] ?? "";
    const resolved = ChordResolver.resolveRoman(symbol, tonicPc) ?? ChordResolver.resolveSymbol(symbol);

    if (resolved === null) {
      return null;
    }

    return { symbol, rootPc: resolved.rootPc, intervals: resolved.intervals };
  }

  static intervalName(semitones: number): string
  {
    const names = ["R", "b9", "9", "b3", "3", "11", "#11", "5", "b13", "13", "b7", "7"];

    return names[semitones] ?? `+${semitones}`;
  }

  static tonicPc(tonic: string): number
  {
    const map: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const letter = tonic.slice(0, 1).toUpperCase();
    const accidental = tonic.slice(1).replace("s", "#");
    let pc = map[letter] ?? 0;

    for (const character of accidental) {
      if (character === "#") {
        pc += 1;
      } else if (character === "b") {
        pc -= 1;
      }
    }

    return ((pc % 12) + 12) % 12;
  }

  static barOf(input: ListenObservationInput, frame: number, barTicks: number): number
  {
    const barFrames = Math.max(1, input.framesAt(barTicks));

    return 1 + Math.floor((frame - input.fromFrame) / barFrames);
  }
}
