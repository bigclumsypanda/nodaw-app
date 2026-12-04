import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";

export interface RecommendedPacksDialogProps
{
  readonly packs: readonly ContentIndexPack[];
  readonly title: string;
  readonly onClose: () => void;
}
