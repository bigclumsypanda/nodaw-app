export interface StudioSetupStatus
{
  readonly state: "queued" | "running" | "done" | "failed" | "stopped";
  readonly done: number;
  readonly total: number;
  readonly error: string | null;
}
