import type { LucideIcon } from "lucide-react";

import type { Instrument } from "@/Application/Instruments/Types/Instrument";
import type { InstrumentKind } from "@/Application/Plugins/Types/InstrumentKind";

export type SoundGlyph = { readonly instrument: Instrument } | { readonly kind: InstrumentKind } | { readonly icon: LucideIcon };
