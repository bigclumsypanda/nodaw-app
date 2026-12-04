import type { TakeSection } from "@/Domain/Music/Takes/Interfaces/TakeSection";
import { cn } from "@/Views/Lib/Cn/cn";

const ROLE_COLORS: Readonly<Record<string, string>> = {
  verse: "bg-chart-1/70",
  chorus: "bg-chart-2/70",
  prechorus: "bg-chart-3/70",
  bridge: "bg-chart-4/70",
  inst: "bg-chart-5/60",
  break: "bg-chart-5/40",
};

export function TakeSectionBar(
  { sections, starts, position, onPlay }: { readonly sections: readonly TakeSection[]; readonly starts: readonly number[]; readonly position: number; readonly onPlay: (seconds: number) => void },
)
{
  return (
    <div className="flex h-7 w-full gap-px overflow-hidden rounded-md" data-testid="take-sections">
      {sections.map((section, index) => {
        const start = starts[index] ?? 0;
        const end = starts[index + 1] ?? Infinity;

        return (
          <button
            key={`${section.name}-${section.startBar}`}
            className={cn(
              "min-w-0 truncate px-1 text-[10px] font-medium text-foreground transition-opacity hover:opacity-80",
              ROLE_COLORS[section.role] ?? "bg-muted",
              position >= start && position < end && "ring-2 ring-primary ring-inset",
            )}
            style={{ flexGrow: section.bars, flexBasis: 0 }}
            title={`${section.name} · ${section.bars} · ${section.startBar}–${section.startBar + section.bars - 1}`}
            type="button"
            onClick={() => onPlay(start)}
          >
            {section.name}
          </button>
        );
      })}
    </div>
  );
}
