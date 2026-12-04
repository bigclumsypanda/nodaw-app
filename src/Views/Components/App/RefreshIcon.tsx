import { RefreshCw } from "lucide-react";

import { cn } from "@/Views/Lib/Cn/cn";

// Spin a wrapper, not the svg: WebKitGTK painted a stale unrotated copy under a spinning svg
export function RefreshIcon({ spinning }: { readonly spinning: boolean })
{
  return (
    <span aria-hidden="true" className={cn("inline-flex size-3.5 items-center justify-center", spinning && "animate-spin")}>
      <RefreshCw className="size-3.5" />
    </span>
  );
}
