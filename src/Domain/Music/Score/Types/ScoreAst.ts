export type DiagnosticCode =
  | "syntax"
  | "unknown-section"
  | "unknown-track"
  | "reserved-pitch"
  | "impossible-reference"
  | "pattern-too-long"
  | "limit-exceeded"
  | "ref-cycle"
  | "ref-depth"
  | "inactive-macro"
  | "unknown-param"
  | "unknown-take"
  | "unknown-gear";

export type ScoreDiagnostic = {
  readonly line: number;
  readonly column: number;
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly hint: string;
};

export type SongHeader = {
  readonly tempo: number;
  readonly keyTonic: string;
  readonly keyMode: string;
  readonly meterNum: number;
  readonly meterDen: number;
  readonly swing: number;
  readonly seed: number;
  readonly gen: number;
  readonly feel: string | null;
  readonly feelAmount: number | null;
  readonly line: number;
};

export type FormEntry = {
  readonly section: string;
  readonly variant: string | null;
  readonly bars: number;
  readonly occurrence: number;
  readonly line: number;
};

export type ChordsLine = {
  readonly section: string;
  readonly variant: string | null;
  readonly symbols: ReadonlyArray<string>;
  readonly line: number;
};

export type TrackDef = {
  readonly name: string;
  readonly sound: string;
  readonly take: TrackTake | null;
  readonly role: string;
  readonly degrees: "mode" | "major";
  readonly articulation: string | null;
  readonly chain: string | null;
  readonly amp: string | null;
  readonly cab: string | null;
  readonly line: number;
};

export type LayerDef = {
  readonly name: string;
  readonly parent: string;
  readonly level: number;
  readonly sound: string | null;
  readonly articulation: string | null;
  readonly line: number;
};

export type TrackTake = {
  readonly take: string;
  readonly stem: string;
};

export type TakeDef = {
  readonly name: string;
  readonly file: string;
  readonly label: string | null;
  readonly line: number;
};

export type ClipKind = "chord" | "line" | "melody" | "arp" | "drums" | "notes" | "abc" | "ref" | "audio" | "scratch";

export type ClipLine = {
  readonly track: string;
  readonly section: string;
  readonly occurrence: number | null;
  readonly variant: string | null;
  readonly kind: ClipKind;
  readonly refTarget: string | null;
  readonly pattern: string | null;
  readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly line: number;
};

export type ImpliedClip = {
  readonly track: string;
  readonly addrs: ReadonlyArray<SectionAddress>;
  readonly pattern: string | null;
  readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly line: number;
};

export type SectionDef = {
  readonly name: string;
  readonly keyTonic: string | null;
  readonly keyMode: string | null;
  readonly tempo: number | null;
  readonly meterNum: number | null;
  readonly meterDen: number | null;
  readonly line: number;
};

export type SectionAddress = {
  readonly section: string;
  readonly occurrence: number | null;
  readonly variant: string | null;
};

export type MacroDef = {
  readonly track: string;
  readonly name: string;
  readonly target: string;
  readonly range: string | null;
  readonly curve: string | null;
  readonly defaultValue: string | null;
  readonly line: number;
};

export type PatchDef = {
  readonly name: string;
  readonly text: string;
  readonly line: number;
};

export type ReferenceDef = {
  readonly name: string;
  readonly asset: string | null;
  readonly lufs: number;
  readonly lra: number;
  readonly crestDb: number;
  readonly width: number;
  readonly bandsDb: ReadonlyArray<number>;
  readonly line: number;
};

export type PluginDef = {
  readonly slug: string;
  readonly id: string;
  readonly line: number;
};

export type GearDef = {
  readonly kind: "amp" | "cab";
  readonly alias: string;
  readonly asset: string;
  readonly line: number;
};

export type MixEntry = {
  readonly track: string;
  readonly params: Readonly<Record<string, string | number>>;
};

export type AutomationPointDef = {
  readonly bar: number | null;
  readonly beat: number;
  readonly value: number;
};

export type AutomationDef = {
  readonly track: string;
  readonly target: string;
  readonly section: string;
  readonly occurrence: number | null;
  readonly points: ReadonlyArray<AutomationPointDef>;
  readonly shape: "linear" | "exp" | null;
  readonly line: number;
};

export type FxEqBandDef = {
  readonly hz: number;
  readonly gainDb: number;
  readonly q: number;
  readonly shape: "bell" | "lowshelf" | "highshelf" | "lowcut" | "highcut";
};

export type FxSlotDef = {
  readonly kind: string;
  readonly name: string | null;
  readonly bypass: boolean;
  readonly arg: string | null;
  readonly bands: ReadonlyArray<FxEqBandDef>;
  readonly flags: ReadonlyArray<string>;
  readonly params: Readonly<Record<string, number>>;
  readonly words: Readonly<Record<string, string>>;
};

export type FxChainDef = {
  readonly target: string;
  readonly slots: ReadonlyArray<FxSlotDef>;
  readonly line: number;
};

export type Score = {
  readonly header: SongHeader;
  readonly form: ReadonlyArray<FormEntry>;
  readonly sections: ReadonlyArray<SectionDef>;
  readonly chords: ReadonlyArray<ChordsLine>;
  readonly tracks: ReadonlyArray<TrackDef>;
  readonly layers: ReadonlyArray<LayerDef>;
  readonly patches: ReadonlyArray<PatchDef>;
  readonly plugins: ReadonlyArray<PluginDef>;
  readonly gear: ReadonlyArray<GearDef>;
  readonly takes: ReadonlyArray<TakeDef>;
  readonly references: ReadonlyArray<ReferenceDef>;
  readonly clips: ReadonlyArray<ClipLine>;
  readonly macros: ReadonlyArray<MacroDef>;
  readonly mix: ReadonlyArray<MixEntry>;
  readonly automation: ReadonlyArray<AutomationDef>;
  readonly effects: ReadonlyArray<FxChainDef>;
  readonly master: Readonly<Record<string, string>>;
  readonly diagnostics: ReadonlyArray<ScoreDiagnostic>;
};
