import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";

export interface PackTermsDialogProps
{
  readonly pack: ContentIndexPack;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onAccept: () => void;
}
