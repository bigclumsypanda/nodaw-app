import { ARTICULATION_SWITCH_LEAD_SECONDS, KEYSWITCH_VELOCITY, PLAN_SAMPLE_RATE, SLIDE_EMULATION } from "@/Application/Audio/Config/AudioPlanConfig";
import { REVERSE_TECHNIQUE } from "@/Application/Audio/Config/ReverseTechniqueConfig";
import type { NoteArticulationPlay } from "@/Application/Audio/Interfaces/NoteArticulationPlay";
import type { PlacedNote } from "@/Application/Audio/Interfaces/PlacedNote";
import type { Articulation } from "@/Application/Audio/Types/Articulation";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import { ARTICULATION_SHAPES } from "@/Domain/Music/Expansion/Config/ArticulationShapes";
import type { ArticulationName } from "@/Domain/Music/Expansion/Types/ArticulationName";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { PlanHashing } from "./PlanHashing";
import { PluginSwitchEvents } from "./PluginSwitchEvents";
import { TrackNoteTiming } from "./TrackNoteTiming";

export class PlanEventBuilder
{
  static build(score: Score, performed: PerformedScore, framesAt: (tick: number) => number, plays: ReadonlyMap<string, NoteArticulationPlay> = new Map()): PlanEvent[]
  {
    const known = new Set<string>([...score.tracks.map((track) => track.name), ...score.layers.map((layer) => layer.name)]);
    const usedNoteIds = new Set<number>();
    const notesByTrack = new Map<string, PlacedNote[]>();
    // Keep performed order: same-frame events (a pedal change and a note) stay as the expansion wrote them.
    const ordered: Array<PlacedNote | PlanEvent> = [];

    for (const event of performed.events) {
      if (!known.has(event.source.track)) {
        continue;
      }

      if (event.kind === "note") {
        const placed = PlanEventBuilder.place(event, PlanHashing.noteId(event.id, usedNoteIds), framesAt, plays.get(event.id) ?? null);
        const track = notesByTrack.get(event.source.track) ?? [];

        track.push(placed);
        notesByTrack.set(event.source.track, track);
        ordered.push(placed);
        continue;
      }

      ordered.push({
        frame: framesAt(event.onsetTick),
        kind: { kind: "control", track: event.source.track, controller: PlanEventBuilder.clampMidi(event.controller), value: PlanEventBuilder.clampMidi(event.value) },
      });
    }

    const switches = new Map<PlacedNote, PlanEvent[]>();

    for (const notes of notesByTrack.values()) {
      TrackNoteTiming.connect(notes);
      TrackNoteTiming.releaseRepeats(notes);
      PlanEventBuilder.switches(notes, plays, usedNoteIds, switches);
    }

    const events = ordered.flatMap((entry) => ("kind" in entry ? [entry] : [...(switches.get(entry) ?? []), ...PlanEventBuilder.slideBends(entry), ...PlanEventBuilder.noteEvents(entry)]));

    events.sort((left, right) => left.frame - right.frame);

    return events;
  }

  private static place(event: NoteEvent, id: number, framesAt: (tick: number) => number, play: NoteArticulationPlay | null): PlacedNote
  {
    const articulation = PlanEventBuilder.articulation(event.articulation);
    const gate = articulation === null ? 1 : ARTICULATION_SHAPES[articulation].gate;
    const onFrame = framesAt(event.onsetTick);
    const gated = Math.max(1, Math.round(event.durationTicks * gate));
    const writtenEndFrame = framesAt(event.onsetTick + event.durationTicks);

    return {
      event,
      id,
      articulation: PlanEventBuilder.played(articulation, play, Math.max(1, framesAt(event.onsetTick + (event.writtenDurationTicks ?? event.durationTicks)) - onFrame)),
      play,
      onFrame,
      writtenEndFrame,
      offFrame: Math.max(onFrame + 1, framesAt(event.onsetTick + gated)),
    };
  }

  private static played(articulation: Articulation | null, play: NoteArticulationPlay | null, lengthFrames: number): Articulation | null
  {
    if (play === null) {
      return articulation;
    }

    return play.name === REVERSE_TECHNIQUE ? { reversed: { layer: play.layer, alignFrames: lengthFrames } } : { custom: play.layer };
  }

  private static switches(notes: readonly PlacedNote[], plays: ReadonlyMap<string, NoteArticulationPlay>, usedNoteIds: Set<number>, out: Map<PlacedNote, PlanEvent[]>): void
  {
    if (plays.size === 0) {
      return;
    }

    const lead = Math.round(ARTICULATION_SWITCH_LEAD_SECONDS * PLAN_SAMPLE_RATE);
    const byOnset = [...notes].sort((left, right) => left.onFrame - right.onFrame);
    let previousOnset = -1;
    let lastSwitch = "";
    let held: { readonly key: string; until: number; readonly offs: PlanEvent[] } | null = null;

    for (const [index, note] of byOnset.entries()) {
      const before = byOnset[index - 1];

      if (before !== undefined && before.onFrame < note.onFrame) {
        previousOnset = before.onFrame;
      }

      const switchTo = note.play?.switchTo ?? null;

      if (switchTo === null) {
        continue;
      }

      const switchKey = JSON.stringify(switchTo);

      if (held !== null && held.key === switchKey && note.onFrame < held.until) {
        held.until = Math.max(held.until, note.offFrame);

        for (const off of held.offs) {
          off.frame = held.until;
        }

        continue;
      }

      const frame = Math.max(0, previousOnset + 1, note.onFrame - lead);
      const key = `${note.onFrame}:${switchKey}`;

      if (key === lastSwitch) {
        continue;
      }

      lastSwitch = key;

      if (switchTo.plugin === undefined) {
        out.set(note, PlanEventBuilder.switchEvents(note, frame, usedNoteIds));
        continue;
      }

      const plugin = PluginSwitchEvents.build(note, frame, switchTo.plugin, usedNoteIds);

      out.set(note, plugin.events);
      held = plugin.holdOffs.length === 0 ? null : { key: switchKey, until: note.offFrame, offs: plugin.holdOffs };
    }
  }

  private static switchEvents(note: PlacedNote, frame: number, usedNoteIds: Set<number>): PlanEvent[]
  {
    const track = note.event.source.track;
    const switchTo = note.play?.switchTo ?? null;

    if (switchTo === null) {
      return [];
    }

    const events: PlanEvent[] = [];

    if (switchTo.cc !== null) {
      events.push({ frame, kind: { kind: "control", track, controller: switchTo.cc.controller, value: switchTo.cc.value } });
    }

    if (switchTo.keyswitch === null) {
      return events;
    }

    const id = PlanHashing.noteId(`${note.event.id}:keyswitch`, usedNoteIds);

    events.push({ frame, kind: { kind: "noteOn", track, id, pitch: switchTo.keyswitch, velocity: KEYSWITCH_VELOCITY, articulation: note.articulation, glide: false } }, {
      frame: frame + 1,
      kind: { kind: "noteOff", track, id, pitch: switchTo.keyswitch },
    });

    return events;
  }

  private static slideBends(note: PlacedNote): PlanEvent[]
  {
    if (note.event.technique !== "slide" || note.play?.name === "slide") {
      return [];
    }

    const { semitones, seconds, steps } = SLIDE_EMULATION;
    const stepFrames = (seconds * PLAN_SAMPLE_RATE) / steps;

    return Array.from({ length: steps + 1 }, (_, step) => ({
      frame: note.onFrame + Math.round(step * stepFrames),
      kind: { kind: "pitchBend" as const, track: note.event.source.track, semitones: step === steps ? 0 : -semitones * (1 - step / steps) },
    }));
  }

  private static noteEvents(note: PlacedNote): PlanEvent[]
  {
    const track = note.event.source.track;
    const pitch = PlanEventBuilder.clampMidi(note.event.midi);

    return [
      {
        frame: note.onFrame,
        kind: {
          kind: "noteOn",
          track,
          id: note.id,
          pitch,
          velocity: PlanEventBuilder.clampVelocity(note.event.velocity),
          articulation: note.articulation,
          glide: note.event.glide,
        },
      },
      { frame: note.offFrame, kind: { kind: "noteOff", track, id: note.id, pitch } },
    ];
  }

  private static articulation(name: string | null): ArticulationName | null
  {
    if (name === null || !Object.hasOwn(ARTICULATION_SHAPES, name)) {
      return null;
    }

    return name as ArticulationName;
  }

  private static clampMidi(value: number): number
  {
    return Math.max(0, Math.min(127, Math.round(value)));
  }

  // Note-on velocity 0 would read as a note-off, so it stays 1..127.
  private static clampVelocity(value: number): number
  {
    return Math.max(1, Math.min(127, Math.round(value)));
  }
}
