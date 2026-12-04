export interface ContentProgress
{
  readonly id: string;
  readonly phase: "install" | "verify" | "download" | "extract" | "import";
  readonly done: number;
  readonly total: number;
}
