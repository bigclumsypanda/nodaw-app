import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/Views/Components/Ui/collapsible";
import type { PackSamplerNotesProps } from "@/Views/Models/Content/Interfaces/PackSamplerNotesProps";

export function PackSamplerNotes({ packId, warnings }: PackSamplerNotesProps)
{
  const { t } = useTranslation("content");

  const split = (warning: string): { readonly label: string; readonly finding: string } => {
    const at = warning.indexOf(": ");

    if (at < 0) {
      return { label: "", finding: warning };
    }

    const label = warning.slice(0, at);

    return { label: label.startsWith(`${packId}/`) ? label.slice(packId.length + 1) : label, finding: warning.slice(at + 2) };
  };

  return (
    <Collapsible className="border-t">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium hover:bg-accent/40" data-testid={`content-notes-${packId}`}>
        <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        {t("pack.notesToggle", { count: warnings.length })}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 px-4 pb-4">
        <p className="text-xs text-muted-foreground">{t("pack.notesHint")}</p>
        <ul className="flex max-h-72 flex-col divide-y overflow-y-auto rounded-md border pr-1 text-xs">
          {warnings.map((warning) => {
            const { label, finding } = split(warning);

            return (
              <li key={warning} className="grid grid-cols-[minmax(0,14rem)_1fr] gap-3 px-3 py-1.5">
                <span className="truncate font-medium" title={label}>{label}</span>
                <span className="text-muted-foreground">{finding}</span>
              </li>
            );
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
