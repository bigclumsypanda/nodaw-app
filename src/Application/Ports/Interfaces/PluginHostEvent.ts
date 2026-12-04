export type PluginHostEvent = { readonly kind: "edited"; readonly node: string } | { readonly kind: "editorClosed"; readonly node: string } | {
  readonly kind: "scanProgress" | "sfzProgress";
  readonly done: number;
  readonly total: number;
} | { readonly kind: "starting"; readonly node: string; readonly plugin: string; readonly name: string | null; readonly stage: "launching" | "restoring" | "ready" };
