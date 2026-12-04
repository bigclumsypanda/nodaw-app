export interface PluginInstallProgress
{
  readonly id: string;
  readonly phase: "download" | "unpack" | "done";
  readonly done: number;
  readonly total: number;
}
