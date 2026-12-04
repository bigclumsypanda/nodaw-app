export interface PresetMeasureFailure
{
  readonly pluginVersion: string;
  readonly presetStamp?: string | null;
  readonly reason: string;
  readonly at: string;
}
