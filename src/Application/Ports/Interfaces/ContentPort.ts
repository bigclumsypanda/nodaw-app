import type { ContentIndex } from "./ContentIndex";
import type { ContentProgress } from "./ContentProgress";

export interface ContentLicense
{
  readonly id: string;
  readonly author: string;
  readonly source: string;
}

export interface ContentArticulation
{
  readonly keyswitch?: number;
  readonly cc?: { readonly controller: number; readonly value: number };
  readonly path?: string;
  readonly gainDb?: number;
}

export interface ContentPackInstrument
{
  readonly id: string;
  readonly name: string;
  readonly path: string;
  // SoundFont bank (128 = drum kit) and program of an SF2 instrument; absent for SFZ.
  readonly bank?: number;
  readonly program?: number;
  readonly tier?: string;
  readonly drumMap?: Readonly<Record<string, { readonly notes: readonly number[]; readonly cc?: Readonly<Record<string, number>> }>>;
  readonly articulations?: Readonly<Record<string, ContentArticulation>>;
  readonly defaultArticulation?: string;
  readonly dynamicsCc?: number;
  readonly vibratoCc?: number;
  readonly defaultChain?: string;
  readonly chainGainDb?: number;
  readonly playableRange?: readonly [number, number];
  readonly tuning?: readonly number[];
  readonly portable?: boolean;
  readonly fillKit?: string;
  readonly sample?: string;
  readonly category?: string;
  readonly roles: readonly string[];
  readonly tags: readonly string[];
  readonly description: string;
  readonly gainDb: number;
}

export type ContentModelKind = "perception" | "sfx-generator" | "music-analysis" | "lyrics" | "vocal-separation";

export interface ContentPackModel
{
  readonly id: string;
  readonly name: string;
  readonly kind: ContentModelKind;
  readonly version: string;
  readonly description: string;
  readonly attribution?: string;
}

export interface ContentPackGear
{
  readonly kind: "amp" | "cab";
  readonly path: string;
  readonly name: string;
  readonly tags?: readonly string[];
}

export interface ContentPackLibrary
{
  readonly path: string;
  readonly format: string;
  readonly missing: boolean;
}

export interface ContentPackSummary
{
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly revision: string | null;
  readonly hash: string;
  readonly license: ContentLicense | null;
  readonly instruments: readonly ContentPackInstrument[];
  readonly models: readonly ContentPackModel[];
  readonly gear: readonly ContentPackGear[];
  readonly fileCount: number;
  readonly bytesTotal: number;
  readonly path: string;
  readonly error: string | null;
  readonly warnings: readonly string[];
  readonly origin: "user" | null;
  readonly library: ContentPackLibrary | null;
}

export interface UserLibraryImport
{
  readonly pack: ContentPackSummary;
  readonly notes: readonly string[];
}

export interface ContentVerifyIssue
{
  readonly path: string;
  readonly state: "missing" | "size" | "hash";
  readonly expected: string;
  readonly actual: string;
}

export interface ContentVerifyResult
{
  readonly id: string;
  readonly valid: boolean;
  readonly checked: number;
  readonly issues: readonly ContentVerifyIssue[];
}

export interface ContentPort
{
  contentRoot(): Promise<string>;
  list(): Promise<readonly ContentPackSummary[]>;
  pickContentSource(): Promise<string | null>;
  install(source: string): Promise<ContentPackSummary>;
  remove(id: string): Promise<void>;
  verify(id: string): Promise<ContentVerifyResult>;
  freeSpace(): Promise<number | null>;
  modelKinds(): Promise<readonly ContentModelKind[]>;
  index(): Promise<ContentIndex>;
  // A pack with license terms downloads only when `acceptedTerms` says the user accepted them.
  download(id: string, acceptedTerms?: boolean): Promise<ContentPackSummary>;
  cancelDownload(id: string): Promise<boolean>;
  demo(id: string): Promise<string>;
  pickLibrary(kind: "folder" | "file"): Promise<string | null>;
  addLibrary(source: string, by: "user" | "assistant"): Promise<UserLibraryImport>;
  cancelLibraryImport(): Promise<void>;
  locateLibrary(id: string): Promise<ContentPackSummary | null>;
  listenForContentProgress(listener: (progress: ContentProgress) => void): Promise<() => void>;
}
