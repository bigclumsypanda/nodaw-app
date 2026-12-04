import type { StudioSetupPanelProps } from "./StudioSetupPanelProps";

export type StudioSetupChooserProps = Pick<StudioSetupPanelProps, "items" | "freeBytes" | "answered" | "onInstall" | "onSkip" | "onOpenLicence">;
