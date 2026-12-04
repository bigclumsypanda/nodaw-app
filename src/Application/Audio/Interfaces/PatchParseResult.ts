import type { PatchMacroDecl } from "@/Application/Audio/Types/PatchMacroDecl";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { PatchVaryDecl } from "@/Application/Audio/Types/PatchVaryDecl";

export type PatchParseResult = { readonly ok: true; readonly nodes: PatchNode[]; readonly macros: PatchMacroDecl[]; readonly varies: PatchVaryDecl[] } | { readonly ok: false; readonly error: string };
