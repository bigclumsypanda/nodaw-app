import type { ControlEvent, NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ClipLine, ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import type { ChordComposition, ResolvedChord } from "../../Theory/Types/TheoryTypes";
import type { SongFeel } from "./SongFeel";

export type BarHarmony = {
  readonly symbol: string;
  readonly chord: ResolvedChord | null;
  readonly noChord: boolean;
  readonly composition: ChordComposition | null;
};

export type ClipExpandInput = {
  readonly clip: ClipLine;
  readonly track: string;
  readonly role: string;
  readonly songFeel: SongFeel;
  readonly section: string;
  readonly occurrence: number;
  readonly variant: string | null;
  readonly startTick: number;
  readonly barTicks: number;
  readonly bars: number;
  readonly harmonies: ReadonlyArray<BarHarmony>;
  readonly tonicPc: number;
  readonly mode: string;
  readonly degreesMajor: boolean;
  readonly swing: number;
  readonly meterNum: number;
  readonly tempo: number;
  readonly namespace: string;
  readonly fillEvery: number | null;
  readonly previousVoicing: ReadonlyArray<number> | null;
  readonly eventIdStart: number;
  readonly eventBudget: ExpansionBudget;
};

export type PlannedClip = {
  readonly clip: ClipLine;
  readonly namespace: string;
};

// A hostile clip cannot allocate past the project event cap; output stays a pure function of the input.
export type ExpansionBudget = {
  remaining: number;
};

export type ArpSlot = {
  readonly offset: number;
  readonly length: number;
  readonly rest: boolean;
  readonly hold: boolean;
  readonly accent: boolean;
  readonly chance: boolean;
  readonly articulation: "staccato" | "tenuto" | null;
};

export type ClipExpandOutput = {
  readonly notes: ReadonlyArray<NoteEvent>;
  readonly controls: ReadonlyArray<ControlEvent>;
  readonly diagnostics: ReadonlyArray<ScoreDiagnostic>;
  readonly closingVoicing: ReadonlyArray<number> | null;
  readonly eventIdNext: number;
  readonly usesGenerator: boolean;
};

export type StepPitch = { readonly ok: true; readonly midi: number } | { readonly ok: false; readonly message: string; readonly hint: string };
