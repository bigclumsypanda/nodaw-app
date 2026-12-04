import type { AutomationDef, ClipKind, FxSlotDef, ReferenceDef, ScoreDiagnostic, TrackTake } from "@/Domain/Music/Score/Types/ScoreAst";

export type ScoreClipAddress = {
  readonly track: string;
  readonly section: string;
  readonly occurrence: number | null;
  readonly variant: string | null;
};

export type ScoreClipPatch = {
  readonly kind?: ClipKind;
  readonly ref?: string | null;
  readonly pattern?: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
  readonly removeParams?: ReadonlyArray<string>;
};

export type ScoreNote = {
  readonly midi: number;
  readonly onsetTick: number;
  readonly durationTicks: number;
  readonly velocity: number;
  readonly articulation?: string | null;
  readonly technique?: string | null;
};

export type ScoreCommand =
  | { readonly kind: "setClip"; readonly address: ScoreClipAddress; readonly patch: ScoreClipPatch }
  | { readonly kind: "removeClip"; readonly address: ScoreClipAddress }
  | { readonly kind: "clearClips"; readonly track: string; readonly section: string | null }
  | { readonly kind: "freezeClip"; readonly address: ScoreClipAddress }
  | { readonly kind: "editClipNotes"; readonly address: ScoreClipAddress; readonly notes: ReadonlyArray<ScoreNote>; readonly provenance?: string }
  | { readonly kind: "setChords"; readonly section: string; readonly variant: string | null; readonly symbols: ReadonlyArray<string> }
  | {
    readonly kind: "setTrack";
    readonly track: string;
    readonly sound?: string;
    readonly role?: string;
    readonly degrees?: "mode" | "major";
    readonly articulation?: string | null;
    readonly chain?: string | null;
    readonly amp?: string | null;
    readonly cab?: string | null;
    readonly take?: TrackTake;
  }
  | { readonly kind: "removeTrack"; readonly track: string }
  | { readonly kind: "duplicateTrack"; readonly track: string; readonly as: string }
  | { readonly kind: "moveTrack"; readonly from: number; readonly to: number }
  | { readonly kind: "setLayer"; readonly name: string; readonly parent: string; readonly level: number; readonly sound?: string | null; readonly articulation?: string | null }
  | { readonly kind: "setPatch"; readonly name: string; readonly text: string }
  | { readonly kind: "removePatch"; readonly name: string }
  | { readonly kind: "setPlugin"; readonly slug: string; readonly id: string }
  | { readonly kind: "removePlugin"; readonly slug: string }
  | { readonly kind: "setGear"; readonly gear: "amp" | "cab"; readonly alias: string; readonly asset: string }
  | { readonly kind: "removeGear"; readonly gear: "amp" | "cab"; readonly alias: string }
  | { readonly kind: "setTake"; readonly name: string; readonly file: string; readonly label: string | null }
  | { readonly kind: "removeTake"; readonly name: string }
  | { readonly kind: "removeLayer"; readonly name: string }
  | { readonly kind: "moveLayer"; readonly from: number; readonly to: number }
  | {
    readonly kind: "setMacro";
    readonly track: string;
    readonly name: string;
    readonly target: string;
    readonly range?: string | null;
    readonly curve?: string | null;
    readonly defaultValue?: string | null;
  }
  | { readonly kind: "removeMacro"; readonly track: string; readonly name: string }
  | { readonly kind: "setFormBars"; readonly section: string; readonly variant: string | null; readonly occurrence: number; readonly bars: number }
  | { readonly kind: "insertFormEntry"; readonly index: number; readonly section: string; readonly variant: string | null; readonly bars: number }
  | { readonly kind: "removeFormEntry"; readonly index: number }
  | { readonly kind: "moveFormEntry"; readonly from: number; readonly to: number }
  | { readonly kind: "setFormEntryVariant"; readonly index: number; readonly variant: string | null }
  | { readonly kind: "renameSection"; readonly from: string; readonly to: string }
  | {
    readonly kind: "setHeader";
    readonly tempo?: number;
    readonly keyTonic?: string;
    readonly keyMode?: string;
    readonly meterNum?: number;
    readonly meterDen?: number;
    readonly swing?: number;
    readonly seed?: number;
    readonly gen?: number;
    readonly feel?: string | null;
    readonly feelAmount?: number | null;
  }
  | {
    readonly kind: "setSection";
    readonly section: string;
    readonly tempo?: number;
    readonly keyTonic?: string;
    readonly keyMode?: string;
    readonly meterNum?: number;
    readonly meterDen?: number;
  }
  | { readonly kind: "setMix"; readonly track: string; readonly params: Readonly<Record<string, string | number>> }
  | { readonly kind: "adjustMix"; readonly track: string; readonly deltas: Readonly<Record<string, number>> }
  | { readonly kind: "removeMix"; readonly track: string }
  | { readonly kind: "setMaster"; readonly params: Readonly<Record<string, string>> }
  | { readonly kind: "setReference"; readonly reference: Omit<ReferenceDef, "line"> }
  | { readonly kind: "setAutomation"; readonly lane: Omit<AutomationDef, "line"> }
  | { readonly kind: "removeAutomation"; readonly track: string; readonly target: string | null; readonly section: string | null; readonly occurrence: number | null }
  | { readonly kind: "setEffects"; readonly target: string; readonly slots: ReadonlyArray<FxSlotDef> }
  | { readonly kind: "removeEffects"; readonly target: string };

export type ScoreTransactionSource = "user" | "agent";

export type ScoreItemError = {
  readonly index: number;
  readonly error: string;
};

export type ScoreBatchOutcome = {
  readonly ok: true;
  readonly text: string;
  readonly changed: ReadonlyArray<string>;
  readonly inactiveMacros: ReadonlyArray<string>;
  readonly skipped?: ReadonlyArray<ScoreItemError>;
} | {
  readonly ok: false;
  readonly error: string;
  readonly failedIndex?: number;
  readonly appliedCount?: number;
  readonly errors?: ReadonlyArray<ScoreItemError>;
  readonly diagnostics?: ReadonlyArray<ScoreDiagnostic>;
  readonly invalidText?: string;
};

export type ScoreTransactionOutcome = {
  readonly ok: true;
  readonly changed: ReadonlyArray<string>;
  readonly text: string;
  readonly revision: string;
  readonly inactiveMacros: ReadonlyArray<string>;
  readonly skipped?: ReadonlyArray<ScoreItemError>;
} | {
  readonly ok: false;
  readonly error: string;
  readonly failedIndex?: number;
  readonly errors?: ReadonlyArray<ScoreItemError>;
  readonly conflict?: boolean;
  readonly held?: boolean;
  readonly diagnostics?: ReadonlyArray<ScoreDiagnostic>;
};
