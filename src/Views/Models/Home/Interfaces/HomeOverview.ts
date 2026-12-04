export interface HomeOverview
{
  readonly model: string | null;
  readonly modelReady: boolean;
  readonly skills: number | null;
  readonly mcpServers: number | null;
  readonly serverPort: number | null;
  readonly packs: number | null;
  readonly plugins: number | null;
}
