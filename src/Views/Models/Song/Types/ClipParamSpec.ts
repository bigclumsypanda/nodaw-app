export type ClipParamSpec =
  | { readonly kind: "choice"; readonly name: string; readonly labelKey: string; readonly options: readonly string[]; readonly fallback: string; readonly removable?: boolean }
  | { readonly kind: "unit"; readonly name: string; readonly labelKey: string; readonly fallback: number };
