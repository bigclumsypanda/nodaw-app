import { Disc3 } from "lucide-react";

import { cn } from "@/Views/Lib/Cn/cn";

interface CoverArtProps
{
  readonly url: string | null;
  readonly alt: string;
  readonly className?: string;
  readonly inherited?: boolean;
}

export function CoverArt({ url, alt, className, inherited = false }: CoverArtProps)
{
  return (
    <div className={cn("relative aspect-square shrink-0 overflow-hidden rounded-md border bg-gradient-to-br from-muted to-muted/40", className)}>
      {url === null && <Disc3 aria-hidden="true" className="absolute inset-0 m-auto size-1/2 text-muted-foreground/40" />}
      {url !== null && <img alt={alt} className={cn("size-full animate-in object-cover fade-in-0 duration-200", inherited && "opacity-60 saturate-50")} draggable={false} src={url} />}
    </div>
  );
}
