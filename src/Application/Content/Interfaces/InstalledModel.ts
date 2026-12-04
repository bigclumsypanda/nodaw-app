import type { ContentPackModel, ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

export interface InstalledModel
{
  readonly pack: ContentPackSummary;
  readonly model: ContentPackModel;
}
