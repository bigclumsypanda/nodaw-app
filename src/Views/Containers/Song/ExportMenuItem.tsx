import { DropdownMenuItem } from "@/Views/Components/Ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import type { ExportMenuItemProps } from "@/Views/Models/Song/Interfaces/ExportMenuItemProps";

export function ExportMenuItem({ icon: Icon, label, blocked, onSelect }: ExportMenuItemProps)
{
  const item = (
    <DropdownMenuItem disabled={blocked !== null} onSelect={onSelect}>
      <Icon aria-hidden="true" />
      {label}
    </DropdownMenuItem>
  );

  if (blocked === null) {
    return item;
  }

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div aria-description={blocked}>{item}</div>
        </TooltipTrigger>
        <TooltipContent className="max-w-64" side="left">{blocked}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
