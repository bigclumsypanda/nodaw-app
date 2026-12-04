export interface StudioState
{
  readonly phase: "ready" | "song" | "plugins" | "tracks";
  readonly done: number;
  readonly total: number;
}
