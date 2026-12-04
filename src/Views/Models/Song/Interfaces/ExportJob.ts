export interface ExportJob
{
  readonly title: string;
  readonly run: (rendering: () => void) => Promise<string | null>;
  readonly failure: (message: string) => string;
}
