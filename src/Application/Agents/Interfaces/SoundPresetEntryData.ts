export interface SoundPresetEntryData
{
  readonly id: string;
  readonly source: "sampled" | "synth";
  readonly tier: string;
  readonly pack: string | null;
  readonly lanes?: readonly string[];
  readonly articulations?: readonly string[];
  readonly defaultArticulation?: string;
  readonly chain?: string;
  readonly playableRange?: readonly [number, number];
  readonly tuning?: readonly number[];
  readonly oneShot?: true;
  readonly roles: readonly string[];
  readonly tags: readonly string[];
  readonly description: string;
  readonly macros: readonly { readonly name: string; readonly target: string }[];
}
