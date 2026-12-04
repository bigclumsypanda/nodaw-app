import { KeyboardMusic, Library } from "lucide-react";
import type { ReactNode } from "react";

import { InstrumentRecognizer } from "@/Application/Instruments/Models/InstrumentRecognizer";
import type { PluginManagerRow } from "@/Application/Plugins/Interfaces/PluginManagerRow";
import { InstrumentIcon } from "@/Views/Components/Instruments/InstrumentIcon";
import { PLUGIN_KIND_ICONS } from "@/Views/Models/Plugins/Config/PluginKindIcons";
import { PluginShownKind } from "@/Views/Models/Plugins/Models/PluginShownKind";

import { InstrumentKindIcon } from "./InstrumentKindIcon";

export function PluginAvatar({ row }: { readonly row: Pick<PluginManagerRow, "kind" | "name" | "quality"> })
{
  const shown = PluginShownKind.of(row);
  let Icon = PLUGIN_KIND_ICONS[row.kind];

  if (row.kind === "instrument") {
    Icon = row.quality.container ? Library : KeyboardMusic;
  }

  let icon: ReactNode = <Icon className="size-5" />;

  if (shown !== null) {
    icon = <InstrumentKindIcon className="size-5" kind={shown} />;
  }

  const named = shown === null ? null : InstrumentRecognizer.named({ texts: [row.name] });

  if (named !== null && row.quality.kinds.some((kind) => kind === InstrumentRecognizer.family(named))) {
    icon = <InstrumentIcon className="size-5" instrument={named} />;
  }

  return (
    <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/80">
      {icon}
    </span>
  );
}
