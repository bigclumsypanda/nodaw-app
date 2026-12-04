import type { StudioSetupItem } from "@/Application/Content/Interfaces/StudioSetupItem";

export interface StudioSetupItemCardProps
{
  readonly item: StudioSetupItem;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly onOpenLicence: (url: string) => void;
}
