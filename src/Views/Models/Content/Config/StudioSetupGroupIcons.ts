import { BrainCircuit, type LucideIcon, Piano, Puzzle, Speaker } from "lucide-react";

import type { StudioSetupGroup } from "@/Application/Content/Types/StudioSetupGroup";

export const STUDIO_SETUP_GROUP_ICONS = {
  instruments: Piano,
  plugins: Puzzle,
  gear: Speaker,
  models: BrainCircuit,
} satisfies Record<StudioSetupGroup, LucideIcon>;
