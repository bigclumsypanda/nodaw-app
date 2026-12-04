// Ids match the native `AudioFormat` values and the extension the save dialog forces.
export interface ExportAudioFormat
{
  readonly id: string;
  readonly labelKey: string;
  readonly extension: string;
}

export const EXPORT_LOOP_FORMATS: readonly ExportAudioFormat[] = [
  { id: "wav16", labelKey: "bootstrap.exportFormatWav16", extension: ".wav" },
  { id: "wav24", labelKey: "bootstrap.exportFormatWav24", extension: ".wav" },
  { id: "wav32f", labelKey: "bootstrap.exportFormatWav32f", extension: ".wav" },
  { id: "flac", labelKey: "bootstrap.exportFormatFlac", extension: ".flac" },
  { id: "ogg", labelKey: "bootstrap.exportFormatOgg", extension: ".ogg" },
];
