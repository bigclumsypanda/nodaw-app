export interface SoundChoiceEntryData
{
  readonly id: string;
  readonly tier: string;
  readonly source: "sampled" | "synth" | "plugin";
  readonly rated?: string;
  readonly about: string;
  readonly articulations?: readonly string[];
  readonly lanes?: string;
  readonly oneShot?: true;
  readonly range?: string;
  readonly chain?: string;
}
