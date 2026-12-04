import type { ContentLicense } from "./ContentPort";

export interface ContentIndexFile
{
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ContentIndexInstrument
{
  readonly id: string;
  readonly name: string;
  readonly roles: readonly string[];
  readonly tags: readonly string[];
  readonly description: string;
}

export interface ContentIndexModel
{
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly description: string;
}

export interface ContentIndexAcceptance
{
  readonly summary: string;
  readonly documents: readonly { readonly title: string; readonly url: string }[];
}

export interface ContentIndexPack
{
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly revision: string;
  readonly tier: "core" | "recommended" | "optional" | "share-alike";
  readonly summary: string;
  readonly license: ContentLicense;
  readonly installedBytes: number;
  readonly instruments: readonly ContentIndexInstrument[];
  readonly models?: readonly ContentIndexModel[];
  readonly acceptance?: ContentIndexAcceptance;
  readonly parts: readonly ContentIndexFile[];
  readonly manifest?: { readonly files: readonly { readonly path: string; readonly bytes: number }[] };
  readonly demo?: ContentIndexFile;
}

export interface ContentIndex
{
  readonly format: { readonly id: string; readonly version: number };
  readonly packs: readonly ContentIndexPack[];
}
