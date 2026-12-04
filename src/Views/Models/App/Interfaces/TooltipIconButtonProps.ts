import type { ComponentProps, ReactNode } from "react";

import type { Button } from "@/Views/Components/Ui/button";

export interface TooltipIconButtonProps extends Omit<ComponentProps<typeof Button>, "children" | "size">
{
  readonly label: string;
  readonly shortcut?: string;
  readonly side?: "top" | "right" | "bottom" | "left";
  readonly children: ReactNode;
}
