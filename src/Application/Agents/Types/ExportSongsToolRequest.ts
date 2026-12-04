import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";

export type ExportSongsToolRequest = Parameters<AssistantFileServices["exportSongs"]>[0];
