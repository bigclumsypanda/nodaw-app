import type { ClipParamSpec } from "./ClipParamSpec";

export type ClipParamControl = ClipParamSpec & { readonly value: string | number; readonly written: boolean };
