import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";

import type { SoundMacroTable } from "./SoundMacroTable";

export type SoundRecipeCompilation = { readonly ok: true; readonly instrument: InstrumentPlan; readonly macros: SoundMacroTable | null } | { readonly ok: false; readonly error: string };
