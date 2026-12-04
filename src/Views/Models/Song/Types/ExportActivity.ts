export type ExportActivity =
  | {
    readonly state: "running";
    readonly title: string;
    readonly phase: "mixing" | "rendering";
    readonly fraction: number | null;
    readonly pass: number;
    readonly startedAt: number;
  }
  | { readonly state: "done"; readonly title: string; readonly message: string }
  | { readonly state: "failed"; readonly title: string; readonly message: string };
