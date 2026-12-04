export const SONGS_EXPORT_FORMATS = [
  { id: "mp3", label: "songsExport.formatMp3" },
  { id: "wav", label: "songsExport.formatWav" },
  { id: "flac", label: "songsExport.formatFlac" },
] as const;

export const SONGS_EXPORT_LOUDNESS = [
  { id: "match", label: "songsExport.loudnessMatch", hint: "songsExport.loudnessMatchHint" },
  { id: "own", label: "songsExport.loudnessOwn", hint: "songsExport.loudnessOwnHint" },
] as const;

export const SONGS_EXPORT_CHOICE_CLASS = "px-3 data-[state=on]:bg-primary/10 data-[state=on]:font-semibold data-[state=on]:text-foreground";
