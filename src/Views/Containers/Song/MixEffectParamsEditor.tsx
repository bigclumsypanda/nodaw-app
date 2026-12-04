import { useTranslation } from "react-i18next";

import { REVERB_SPACES } from "@/Application/Audio/Config/ReverbSpacesConfig";
import { FX_AIRWINDOWS, FX_DELAY_NOTES, FX_KINDS } from "@/Domain/Music/Score/Config/FxKinds";
import type { FxKind } from "@/Domain/Music/Score/Config/FxKinds";
import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { Switch } from "@/Views/Components/Ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { TOGGLE_CHIP_CLASS } from "@/Views/Models/Instruments/Config/InstrumentChipStyles";
import type { MixEffectEditorProps } from "@/Views/Models/Song/Interfaces/MixEffectEditorProps";
import { FxParamFormat } from "@/Views/Models/Song/Models/FxParamFormat";

import { MixPluginSlot } from "./MixPluginSlot";

export function MixEffectParamsEditor({ track, slot, index, disabled, onChange }: MixEffectEditorProps)
{
  const { t } = useTranslation("home");
  const spec = FX_KINDS[slot.kind as FxKind] as { params: Record<string, { range: readonly [number, number]; fallback: number }> } | undefined;
  const timed = slot.kind === "delay" && slot.params["ms"] !== undefined;
  const params = Object.entries(spec?.params ?? {}).filter(([name]) => slot.kind !== "delay" || name !== "ms" || timed);
  const algorithm = slot.kind === "aw" ? FX_AIRWINDOWS[slot.arg ?? ""] : undefined;

  const set = (name: string, value: number): void => {
    onChange({ params: { ...slot.params, [name]: value } });
  };

  return (
    <div className="flex flex-col gap-3" data-testid={`mix-fx-params-${slot.kind}`}>
      {slot.kind === "delay" && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{t("bootstrap.fx.noteTitle")}</span>
          <div className="flex flex-wrap items-center gap-3">
            <ToggleGroup
              aria-label={t("bootstrap.fx.note")}
              className="flex-wrap"
              data-testid="mix-fx-delay-notes"
              disabled={disabled}
              size="sm"
              spacing={1}
              type="single"
              value={timed ? "ms" : (slot.arg ?? "1/8")}
              variant="outline"
              onValueChange={(note) => {
                if (note === "") {
                  return;
                }

                onChange(note === "ms" ? { arg: null, params: { ...slot.params, ms: 250 } } : { arg: note, params: Object.fromEntries(Object.entries(slot.params).filter(([name]) => name !== "ms")) });
              }}
            >
              {Object.keys(FX_DELAY_NOTES).map((note) => (
                <ToggleGroupItem key={note} className={TOGGLE_CHIP_CLASS} data-testid={`mix-fx-delay-note-${note}`} value={note}>
                  {note}
                </ToggleGroupItem>
              ))}
              <ToggleGroupItem className={TOGGLE_CHIP_CLASS} data-testid="mix-fx-delay-note-ms" value="ms">
                {t("bootstrap.fx.noteMs")}
              </ToggleGroupItem>
            </ToggleGroup>
            <label className="flex items-center gap-2 text-xs">
              <Switch
                checked={slot.flags.includes("pingpong")}
                disabled={disabled}
                size="sm"
                onCheckedChange={(on) => onChange({ flags: on ? ["pingpong"] : [] })}
              />
              {t("bootstrap.fx.pingpong")}
            </label>
          </div>
        </div>
      )}
      {slot.kind === "reverb" && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{t("bootstrap.fx.spaceTitle")}</span>
          <ToggleGroup
            aria-label={t("bootstrap.fx.space")}
            className="grid w-full grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-1.5"
            data-testid="mix-fx-reverb-spaces"
            disabled={disabled}
            type="single"
            value={slot.arg ?? ""}
            onValueChange={(space) => space !== "" && onChange({ arg: space })}
          >
            {Object.entries(REVERB_SPACES).map(([space, about]) => (
              <ToggleGroupItem
                key={space}
                className="h-auto min-w-0 flex-col items-start gap-0 rounded-md border px-2 py-1.5 text-left font-normal data-[state=on]:border-primary/50 data-[state=on]:bg-primary/10"
                data-testid={`mix-fx-reverb-space-${space}`}
                value={space}
              >
                <span className="w-full truncate text-xs font-medium">{space}</span>
                <span className="w-full truncate text-[11px] text-muted-foreground">{about}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )}
      {slot.kind === "aw" && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{t("bootstrap.fx.algorithmTitle")}</span>
          <ToggleGroup
            aria-label={t("bootstrap.fx.algorithm")}
            className="flex-wrap"
            data-testid="mix-fx-aw-algorithms"
            disabled={disabled}
            size="sm"
            spacing={1}
            type="single"
            value={slot.arg ?? ""}
            variant="outline"
            onValueChange={(name) => name !== "" && onChange({ arg: name, params: { mix: slot.params["mix"] ?? 1 } })}
          >
            {Object.entries(FX_AIRWINDOWS).map(([name, entry]) => (
              <ToggleGroupItem key={name} className={TOGGLE_CHIP_CLASS} data-testid={`mix-fx-aw-${name}`} value={name}>
                {entry.algorithm}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )}
      {slot.kind === "plugin" && <MixPluginSlot index={index} slot={slot} track={track} />}
      {slot.words["sc"] !== undefined && <p className="text-xs text-muted-foreground">{t("bootstrap.fx.sidechain", { track: slot.words["sc"] })}</p>}
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 @3xl:grid-cols-3 @6xl:grid-cols-4">
        {params.map(([name, entry]) => (
          <ValueSlider
            key={name}
            ariaLabel={t(`bootstrap.fx.param.${name}`)}
            disabled={disabled}
            format={(value) => FxParamFormat.format(name, value)}
            label={t(`bootstrap.fx.param.${name}`)}
            max={entry.range[1]}
            min={entry.range[0]}
            step={FxParamFormat.step(name, entry.range)}
            testId={`mix-fx-param-${name}`}
            value={slot.params[name] ?? entry.fallback}
            onCommit={(value) => set(name, value)}
          />
        ))}
        {algorithm?.params.map((name) => (
          <ValueSlider
            key={name}
            ariaLabel={name}
            disabled={disabled}
            format={(value) => (slot.params[name] === undefined ? t("bootstrap.fx.awDefault") : value.toFixed(2))}
            label={name}
            max={1}
            min={0}
            step={0.01}
            value={slot.params[name] ?? 0.5}
            onCommit={(value) => set(name, value)}
          />
        ))}
      </div>
    </div>
  );
}
