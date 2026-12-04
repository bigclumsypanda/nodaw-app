import type { ScratchCurves, ScratchGesture } from "./ScratchCurves";

export type EventSource = {
  readonly track: string;
  readonly section: string;
  readonly occurrence: number;
  readonly variant: string | null;
  readonly clipLine: number;
  readonly stepIndex: number;
};

export type NoteEvent = {
  readonly kind: "note";
  readonly id: string;
  readonly midi: number;
  readonly onsetTick: number;
  readonly durationTicks: number;
  readonly velocity: number;
  readonly articulation: string | null;
  readonly glide: boolean;
  readonly source: EventSource;
  readonly randomKey: string;
  readonly drumLane?: string;
  readonly technique?: string;
  readonly velocityWritten?: true;
  readonly writtenDurationTicks?: number;
};

export type ControlEvent = {
  readonly kind: "cc";
  readonly id: string;
  readonly controller: number;
  readonly value: number;
  readonly exact?: number;
  readonly onsetTick: number;
  readonly source: EventSource;
};

export type PerformedMarker = {
  readonly section: string;
  readonly variant: string | null;
  readonly occurrence: number;
  readonly startTick: number;
  readonly bars: number;
};

export type MacroBinding = {
  readonly track: string;
  readonly name: string;
  readonly target: string;
  readonly active: boolean;
};

export type PerformedLayer = {
  readonly track: string;
  readonly parent: string;
  readonly level: number;
};

export type PerformedAudioClip = {
  readonly track: string;
  readonly section: string;
  readonly occurrence: number;
  readonly variant: string | null;
  readonly startTick: number;
  readonly barTicks: number;
  readonly bars: number;
  readonly tempo: number;
  readonly meterNum: number;
  readonly meterDen: number;
  readonly keyTonic: string;
  readonly keyMode: string;
  readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly line: number;
  readonly following: ReadonlyArray<PerformedSection>;
};

export type PerformedScratch = {
  readonly track: string;
  readonly section: string;
  readonly occurrence: number;
  readonly onsetTick: number;
  readonly durationTicks: number;
  readonly seconds: number;
  readonly gesture: ScratchGesture;
  readonly curves: ScratchCurves;
  readonly sample: string | null;
  readonly notes: ReadonlyArray<number>;
  readonly stem: string;
  readonly from: number;
  readonly gainDb: number;
  readonly line: number;
};

export type PerformedSection = {
  readonly section: string;
  readonly bars: number;
  readonly tempo: number;
  readonly meterNum: number;
  readonly meterDen: number;
};

export type PerformedScore = {
  readonly ticksPerQuarter: number;
  readonly tempo: number;
  readonly durationTicks: number;
  readonly events: ReadonlyArray<NoteEvent | ControlEvent>;
  readonly audio: ReadonlyArray<PerformedAudioClip>;
  readonly scratches: ReadonlyArray<PerformedScratch>;
  readonly markers: ReadonlyArray<PerformedMarker>;
  readonly layers: ReadonlyArray<PerformedLayer>;
  readonly macros: ReadonlyArray<MacroBinding>;
  readonly diagnostics: ReadonlyArray<import("../../Score/Types/ScoreAst").ScoreDiagnostic>;
  readonly gen: number;
  readonly prng: string;
};
