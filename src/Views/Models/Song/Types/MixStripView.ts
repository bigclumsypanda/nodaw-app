import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { StutterMode } from "@/Application/Audio/Types/StutterMode";
import type { StutterRate } from "@/Application/Audio/Types/StutterRate";
import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { MixCharacterView } from "./MixCharacterView";
import type { MixControlView } from "./MixControlView";

export interface MixSendView
{
  readonly bus: string;
  readonly gainDb: number;
}

export interface MixInsertView
{
  readonly kind: string;
}

export interface MixAutomationView
{
  readonly target: string;
  readonly section: string;
  readonly points: number;
}

export interface MixStripView
{
  readonly track: string;
  readonly levelDb: number;
  readonly pan: number;
  readonly controls: readonly MixControlView[];
  readonly character: readonly MixCharacterView[];
  readonly sends: readonly MixSendView[];
  readonly inserts: readonly MixInsertView[];
  readonly automation: readonly MixAutomationView[];
  readonly automated: Readonly<Record<string, readonly string[]>>;
  readonly stutter: { readonly rate: StutterRate; readonly mode: StutterMode };
  readonly auto: AutoMixDecision | null;
  readonly effects: readonly FxSlotDef[];
}
