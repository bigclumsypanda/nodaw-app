import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PluginSoundDetails } from "@/Application/Plugins/Interfaces/PluginSoundDetails";
import { Input } from "@/Views/Components/Ui/input";
import { PLUGIN_PARAMS_SHOWN } from "@/Views/Models/Song/Config/PluginParamsConfig";
import type { PluginParametersPanelProps } from "@/Views/Models/Song/Interfaces/PluginParametersPanelProps";
import { PluginParamGroups } from "@/Views/Models/Song/Models/PluginParamGroups";

import { PluginParamControl } from "./PluginParamControl";

export function PluginParametersPanel({ sound, editor, revision, place }: PluginParametersPanelProps)
{
  const { t } = useTranslation("plugins");
  const [query, setQuery] = useState("");
  const [details, setDetails] = useState<PluginSoundDetails | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;

    setError(null);

    editor
      .details(sound)
      .then((loaded) => current && setDetails(loaded))
      .catch((reason: unknown) => current && setError(reason instanceof Error ? reason.message : String(reason)));

    return () => {
      current = false;
    };
  }, [editor, revision, sound]);

  const words = query.toLowerCase().split(/\s+/u).filter((word) => word !== "");
  const matching = (details?.params ?? []).filter((param) => words.every((word) => param.name.toLowerCase().includes(word)));
  const shown = matching.slice(0, PLUGIN_PARAMS_SHOWN);
  const groups = useMemo(() => PluginParamGroups.of(shown, t("track.parametersMain")), [shown, t]);

  const commit = (param: PluginSoundDetails["params"][number], value01: number): void => {
    const value = param.min + (param.max - param.min) * value01;

    try {
      editor.setParam(sound, param.id, param.steps === null ? value : Math.round(value), place ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <div className="flex flex-col gap-3" data-testid="plugin-parameters">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="relative w-full max-w-xs">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label={t("track.parametersSearch")} className="h-8 pl-8 text-xs" placeholder={t("track.parametersSearch")} value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <p className="text-xs text-muted-foreground">{t("track.parametersHint")}</p>
      </div>
      {details === null && error === null && <p className="text-xs text-muted-foreground">{t("track.parametersLoading")}</p>}
      {error !== null && <p className="text-xs text-destructive">{t("track.parametersError", { error })}</p>}
      {details !== null && matching.length === 0 && <p className="text-xs text-muted-foreground">{t("track.parametersNone")}</p>}
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title === "" ? t("track.parameters") : group.title} className="flex flex-col gap-2 border-t pt-2 first:border-t-0 first:pt-0">
          {group.title !== "" && (
            <span className="flex items-center gap-1.5 text-xs font-medium">
              {group.title}
              <span className="font-normal text-muted-foreground tabular-nums">{group.params.length}</span>
            </span>
          )}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(13rem,100%),1fr))] gap-x-5 gap-y-2.5">
            {group.params.map(({ param, label }) => (
              <PluginParamControl
                key={param.id}
                label={label}
                param={param}
                testId={`plugin-param-${param.id}`}
                onCommit={(value01) => commit(param, value01)}
              />
            ))}
          </div>
        </section>
      ))}
      {matching.length > shown.length && <p className="text-xs text-muted-foreground">{t("track.parametersMore", { count: matching.length - shown.length })}</p>}
    </div>
  );
}
