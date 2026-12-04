import type { StudioSetupPanelProps } from "./StudioSetupPanelProps";

export type StudioSetupRunViewProps = Pick<StudioSetupPanelProps, "run" | "names" | "onRetry" | "onCancel" | "onAbandon">;
