import type { NoDawToolInput } from "./NoDawToolInput";

export type NoDawToolValidation = { readonly ok: true; readonly value: NoDawToolInput } | { readonly ok: false; readonly reason: string };
