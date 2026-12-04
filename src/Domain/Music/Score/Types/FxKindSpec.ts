export type FxParamSpec = {
  readonly range: readonly [number, number];
  readonly fallback: number;
};

export type FxKindSpec = {
  readonly params: Readonly<Record<string, FxParamSpec>>;
  readonly words: readonly string[];
  readonly flags: readonly string[];
  readonly args: "none" | "bands" | "note" | "space" | "algorithm" | "plugin" | "positions";
};
