export interface ReleaseNotesProps
{
  // Markdown from the public release manifest; untrusted.
  readonly notes: string;
  readonly onOpenLink: (url: string) => void;
}
