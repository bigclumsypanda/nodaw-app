import { cn } from "@/Views/Lib/Cn/cn";
import { WELCOME_TOUR_POP } from "@/Views/Models/App/Config/WelcomeTourMotionConfig";
import type { WelcomeTourArtCardProps } from "@/Views/Models/App/Interfaces/WelcomeTourArtCardProps";

export function WelcomeTourArtCard({ icon: Icon, caption, delay, children }: WelcomeTourArtCardProps)
{
  return (
    <div
      className="flex min-w-0 flex-1 animate-in flex-col gap-2.5 rounded-xl border bg-card p-3 shadow-sm duration-500 ease-out fill-mode-both fade-in zoom-in-90 slide-in-from-bottom-4"
      style={{ animationDelay: `${delay}ms` }}
    >
      <span className={cn("flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary", WELCOME_TOUR_POP)} style={{ animationDelay: `${delay + 180}ms` }}>
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <div className="min-h-12">{children}</div>
      <span className="text-xs font-medium">{caption}</span>
    </div>
  );
}
