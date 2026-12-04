import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

export type GearPack = Pick<ContentPackSummary, "path" | "gear">;
