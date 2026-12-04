import type { StudioSetupGroup } from "@/Application/Content/Types/StudioSetupGroup";
import type { StudioSetupPreset } from "@/Application/Content/Types/StudioSetupPreset";

export const STUDIO_SETUP_PRESETS: readonly Exclude<StudioSetupPreset, "custom">[] = ["recommended", "everything", "minimal"];

export const STUDIO_SETUP_GROUPS: readonly StudioSetupGroup[] = ["instruments", "plugins", "gear", "models"];
