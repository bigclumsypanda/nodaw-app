import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { PluginArticulationOutput } from "@/Domain/Project/Types/PluginArticulationMap";
import { Button } from "@/Views/Components/Ui/button";
import { Input } from "@/Views/Components/Ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { Switch } from "@/Views/Components/Ui/switch";
import type { PluginArticulationRowProps } from "@/Views/Models/Song/Interfaces/PluginArticulationRowProps";
import { ArticulationMapDraft } from "@/Views/Models/Song/Models/ArticulationMapDraft";
import type { ArticulationOutputType } from "@/Views/Models/Song/Types/ArticulationOutputType";

const TYPES: readonly ArticulationOutputType[] = ["note", "cc", "program", "route"];

const FIELDS: Readonly<Record<ArticulationOutputType, readonly string[]>> = {
  note: ["key", "velocity"],
  cc: ["controller", "value"],
  program: ["program"],
  route: [],
};

export function PluginArticulationRow({ name, articulation, names, onRename, onChange, onRemove }: PluginArticulationRowProps)
{
  const { t } = useTranslation("plugins");

  const setOutput = (index: number, output: PluginArticulationOutput | null): void => {
    const replacement = output === null ? [] : [output];
    const outputs = articulation.outputs.flatMap((existing, at) => (at === index ? replacement : [existing]));

    onChange({ ...articulation, outputs });
  };

  const number = (output: PluginArticulationOutput, index: number, field: string) => {
    const value = (output as unknown as Record<string, number>)[field] ?? 0;

    return (
      <Input
        key={`${field}:${value}`}
        aria-label={t(`articulations.field.${field}`)}
        className="h-7 w-16 text-xs"
        data-testid={`articulation-${name}-${index}-${field}`}
        defaultValue={field === "key" ? ArticulationMapDraft.keyName(value) : String(value)}
        title={field === "key" ? t("articulations.keyHint") : t(`articulations.field.${field}`)}
        onBlur={(event) => {
          const parsed = field === "key" ? ArticulationMapDraft.key(event.target.value) : Number(event.target.value);

          if (parsed !== null && Number.isFinite(parsed) && parsed !== value) {
            setOutput(index, ArticulationMapDraft.set(output, field, parsed));
          }
        }}
      />
    );
  };

  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2" data-testid={`articulation-row-${name}`}>
      <div className="flex items-center gap-2">
        <Select value={name} onValueChange={onRename}>
          <SelectTrigger aria-label={t("articulations.name")} className="h-7 w-40 text-xs" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {names.map((candidate) => <SelectItem key={candidate} value={candidate}>{candidate}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input
          aria-label={t("articulations.title")}
          className="h-7 min-w-0 flex-1 text-xs"
          maxLength={64}
          placeholder={t("articulations.title")}
          value={articulation.title}
          onChange={(event) => onChange({ ...articulation, title: event.target.value })}
        />
        <Button aria-label={t("articulations.remove", { name })} className="size-7" size="icon" variant="ghost" onClick={onRemove}>
          <X aria-hidden className="size-3.5" />
        </Button>
      </div>
      {articulation.outputs.map((output, index) => (
        <div key={`${index}-${output.type}`} className="flex flex-wrap items-center gap-1.5 pl-2 text-xs">
          <Select value={output.type} onValueChange={(type) => setOutput(index, ArticulationMapDraft.output(type as ArticulationOutputType, output.channel))}>
            <SelectTrigger aria-label={t("articulations.type")} className="h-7 w-36 text-xs" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPES.map((type) => <SelectItem key={type} value={type}>{t(`articulations.kind.${type}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          {FIELDS[output.type].map((field) => <span key={field}>{number(output, index, field)}</span>)}
          <span className="text-muted-foreground">{t("articulations.channel")}</span>
          <Input
            key={`channel:${output.channel}`}
            aria-label={t("articulations.channel")}
            className="h-7 w-12 text-xs"
            defaultValue={String(output.channel + 1)}
            onBlur={(event) => {
              const channel = Number(event.target.value) - 1;

              if (Number.isFinite(channel) && channel !== output.channel) {
                setOutput(index, ArticulationMapDraft.set(output, "channel", channel));
              }
            }}
          />
          {output.type === "note" && (
            <label className="flex items-center gap-1 text-muted-foreground">
              <Switch checked={output.hold} size="sm" onCheckedChange={(hold) => setOutput(index, ArticulationMapDraft.set(output, "hold", hold))} />
              {t("articulations.hold")}
            </label>
          )}
          <Button aria-label={t("articulations.removeEvent")} className="size-7" size="icon" variant="ghost" onClick={() => setOutput(index, null)}>
            <X aria-hidden className="size-3" />
          </Button>
        </div>
      ))}
      {articulation.outputs.length < 16 && (
        <Button
          className="self-start"
          size="sm"
          variant="ghost"
          onClick={() => onChange({ ...articulation, outputs: [...articulation.outputs, ArticulationMapDraft.output("note")] })}
        >
          <Plus aria-hidden className="size-3.5" />
          {t("articulations.addEvent")}
        </Button>
      )}
    </div>
  );
}
