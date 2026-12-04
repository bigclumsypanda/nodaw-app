import { ChevronRight, Play, Square } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { FAMILY_INSTRUMENTS } from "@/Application/Instruments/Config/InstrumentsConfig";
import type { InstrumentFamily } from "@/Application/Instruments/Types/InstrumentFamily";
import { InstrumentFamilyFilter } from "@/Views/Components/Instruments/InstrumentFamilyFilter";
import { InstrumentIcon } from "@/Views/Components/Instruments/InstrumentIcon";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/Views/Components/Ui/collapsible";
import { Input } from "@/Views/Components/Ui/input";
import { Switch } from "@/Views/Components/Ui/switch";
import { useInstrumentLabels } from "@/Views/Hooks/Instruments/useInstrumentLabels";
import { cn } from "@/Views/Lib/Cn/cn";
import type { PackInstrumentListProps } from "@/Views/Models/Content/Interfaces/PackInstrumentListProps";
import { PackInstrumentGroups } from "@/Views/Models/Content/Models/PackInstrumentGroups";
import { useContent } from "@/Views/Providers/Content/content-context";

export function PackInstrumentList({ pack, active, audition }: PackInstrumentListProps)
{
  const { t } = useTranslation("content");
  const labels = useInstrumentLabels();
  const { preference, setInstrumentsOffered } = useContent();
  const [query, setQuery] = useState("");
  const [family, setFamily] = useState<InstrumentFamily | "all">("all");
  const hidden = new Set(preference.hiddenInstruments ?? []);
  const words = query.toLowerCase().split(/\s+/u).filter((word) => word !== "");
  const hiddenHere = pack.instruments.filter((instrument) => hidden.has(instrument.id)).length;
  const families = useMemo(() => PackInstrumentGroups.families(pack.instruments), [pack.instruments]);

  const shown = pack.instruments.filter((entry) => {
    const row = PackInstrumentGroups.row(entry);
    const text = `${row.name} ${entry.id} ${labels.instrument(row.instrument)} ${entry.roles.join(" ")} ${entry.tags.join(" ")}`.toLowerCase();

    return (family === "all" || row.family === family) && words.every((word) => text.includes(word));
  });

  const groups = PackInstrumentGroups.groups(shown);
  const shownIds = shown.map((instrument) => instrument.id);
  const filtered = words.length > 0 || family !== "all";

  return (
    <Collapsible className="border-t">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium hover:bg-accent/40" data-testid={`content-instruments-${pack.id}`}>
        <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        {t("pack.instrumentsToggle", { count: pack.instruments.length })}
        <span aria-hidden="true" className="flex min-w-0 items-center gap-1 overflow-hidden text-muted-foreground">
          {families.map((entry) => <InstrumentIcon key={entry.family} className="size-4" instrument={FAMILY_INSTRUMENTS[entry.family]} />)}
        </span>
        {hiddenHere > 0 && <Badge className="ml-auto" variant="secondary">{t("pack.hiddenCount", { count: hiddenHere })}</Badge>}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 px-4 pb-4">
        <p className="text-xs text-muted-foreground">{active ? t("pack.instrumentsHint") : t("pack.instrumentsInactive")}</p>
        {families.length > 1 && (
          <InstrumentFamilyFilter
            families={families}
            label={t("pack.familyFilter")}
            testId={`content-instrument-families-${pack.id}`}
            total={pack.instruments.length}
            value={family}
            onChange={setFamily}
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t("pack.instrumentFilter")}
            className="h-8 max-w-72"
            data-testid={`content-instrument-filter-${pack.id}`}
            placeholder={t("pack.instrumentFilter")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button disabled={shown.length === 0} size="sm" variant="ghost" onClick={() => void setInstrumentsOffered(shownIds, true)}>
            {filtered ? t("pack.offerShown") : t("pack.offerAll")}
          </Button>
          <Button data-testid={`content-instruments-hide-${pack.id}`} disabled={shown.length === 0} size="sm" variant="ghost" onClick={() => void setInstrumentsOffered(shownIds, false)}>
            {filtered ? t("pack.hideShown") : t("pack.hideAll")}
          </Button>
        </div>
        {shown.length === 0 && <p className="text-sm text-muted-foreground">{t("pack.noInstrument")}</p>}
        {audition?.error !== null && audition?.error !== undefined && <p className="text-xs text-destructive" data-testid={`content-instrument-listen-error-${pack.id}`}>{audition.error}</p>}
        <div className="flex max-h-96 flex-col gap-3 overflow-y-auto pr-2">
          {groups.map((group) => (
            <section key={group.family} aria-label={labels.family(group.family)} data-testid={`content-instrument-group-${group.family}`}>
              <h4 className="sticky top-0 z-10 flex items-center gap-1.5 bg-card py-1 text-xs font-medium text-muted-foreground">
                <InstrumentIcon className="size-3.5" instrument={FAMILY_INSTRUMENTS[group.family]} />
                {labels.family(group.family)}
                <span className="tabular-nums">{group.rows.length}</span>
              </h4>
              <ul className="grid grid-cols-1 gap-x-4 gap-y-0.5 md:grid-cols-2">
                {group.rows.map((row) => {
                  const offered = !hidden.has(row.entry.id);

                  const playing = audition?.playing === row.entry.id;

                  return (
                    <li key={row.entry.id} className="group/instrument flex min-w-0 items-center rounded-md hover:bg-accent/40">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2 py-1">
                        <Switch
                          aria-label={t("pack.instrumentOffered", { name: row.entry.name })}
                          checked={offered}
                          data-testid={`content-instrument-${row.entry.id}`}
                          size="sm"
                          onCheckedChange={(checked) => void setInstrumentsOffered([row.entry.id], checked)}
                        />
                        <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md bg-muted", offered ? "text-foreground/80" : "text-muted-foreground/60")}>
                          <InstrumentIcon className="size-4.5" instrument={row.instrument} />
                        </span>
                        <span className="flex min-w-0 flex-col leading-tight">
                          <span className={cn("truncate text-sm", !offered && "text-muted-foreground line-through")} title={row.entry.description || row.entry.name}>
                            {row.name}
                          </span>
                          <span className="truncate text-xs text-muted-foreground" data-testid={`content-instrument-kind-${row.entry.id}`}>{labels.instrument(row.instrument)}</span>
                        </span>
                      </label>
                      {audition !== null && (
                        <Button
                          aria-label={t(playing ? "pack.instrumentStop" : "pack.instrumentListen", { name: row.name })}
                          className={cn("mr-1 size-7 shrink-0", playing ? "text-primary" : "text-muted-foreground opacity-0 group-hover/instrument:opacity-100 focus-visible:opacity-100")}
                          data-testid={`content-instrument-listen-${row.entry.id}`}
                          size="icon"
                          title={t(playing ? "pack.instrumentStop" : "pack.instrumentListen", { name: row.name })}
                          variant="ghost"
                          onClick={() => (playing ? audition.stop() : audition.play(row.entry))}
                        >
                          {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
