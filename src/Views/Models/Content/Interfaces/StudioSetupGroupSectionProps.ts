import type { StudioSetupItem } from "@/Application/Content/Interfaces/StudioSetupItem";
import type { StudioSetupGroup } from "@/Application/Content/Types/StudioSetupGroup";

export interface StudioSetupGroupSectionProps
{
  readonly group: StudioSetupGroup;
  readonly items: readonly StudioSetupItem[];
  readonly selected: ReadonlySet<string>;
  readonly onToggle: (keys: readonly string[], checked: boolean) => void;
  readonly onOpenLicence: (url: string) => void;
}
