import { Button } from "@/Views/Components/Ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { cn } from "@/Views/Lib/Cn/cn";
import type { TooltipIconButtonProps } from "@/Views/Models/App/Interfaces/TooltipIconButtonProps";

export function TooltipIconButton({ label, shortcut, side = "bottom", children, className, variant = "ghost", type = "button", ...props }: TooltipIconButtonProps)
{
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button aria-label={label} className={cn("size-8", className)} size="icon" type={type} variant={variant} {...props}>
            {children}
          </Button>
        </TooltipTrigger>
        <TooltipContent className="flex items-center gap-2" side={side}>
          <span>{label}</span>
          {shortcut !== undefined && <kbd className="rounded bg-background/20 px-1 font-sans text-[10px] font-medium opacity-80">{shortcut}</kbd>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
