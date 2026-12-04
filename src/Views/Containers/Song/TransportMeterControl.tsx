import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Input } from "@/Views/Components/Ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { TRANSPORT_METER_BEATS, TRANSPORT_METER_PRESETS, TRANSPORT_METER_UNITS } from "@/Views/Models/Song/Config/TransportHeaderConfig";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export interface TransportMeterControlProps
{
  readonly num: number;
  readonly den: number;
  readonly onChange: (meter: { readonly meterNum: number; readonly meterDen: number }) => void;
}

export function TransportMeterControl({ num, den, onChange }: TransportMeterControlProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const label = `${num}/${den}`;
  const [beats, setBeats] = useState(String(num));

  useEffect(() => {
    setBeats(String(num));
  }, [num]);

  const write = (meterNum: number, meterDen: number): void => {
    if (meterNum !== num || meterDen !== den) {
      onChange({ meterNum, meterDen });
    }
  };

  const pickPreset = (value: string): void => {
    const [presetNum, presetDen] = value.split("/").map(Number);

    if (presetNum !== undefined && presetDen !== undefined) {
      write(presetNum, presetDen);
    }
  };

  const commitBeats = (): void => {
    const typed = Number.parseInt(beats, 10);

    if (!Number.isInteger(typed) || typed < TRANSPORT_METER_BEATS.min || typed > TRANSPORT_METER_BEATS.max) {
      setBeats(String(num));

      return;
    }

    write(typed, den);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button aria-label={t("bootstrap.transportMeterLabel")} className="h-7 px-2 text-xs font-medium tabular-nums" data-testid="transport-meter" disabled={locked} size="sm" variant="outline">
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-72 flex-col gap-3">
        <h4 className="text-sm font-semibold">{t("bootstrap.transportMeterTitle")}</h4>
        <ToggleGroup className="grid w-full grid-cols-4 gap-1" spacing={1} type="single" value={TRANSPORT_METER_PRESETS.includes(label) ? label : ""} variant="outline" onValueChange={pickPreset}>
          {TRANSPORT_METER_PRESETS.map((preset) => (
            <ToggleGroupItem key={preset} className="tabular-nums" data-testid={`transport-meter-${preset}`} value={preset}>
              {preset}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{t("bootstrap.transportMeterCustom")}</span>
          <Input
            aria-label={t("bootstrap.transportMeterBeats")}
            className="h-8 w-14 text-center tabular-nums"
            data-testid="transport-meter-beats"
            inputMode="numeric"
            value={beats}
            onBlur={commitBeats}
            onChange={(event) => setBeats(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          />
          <span className="text-muted-foreground">/</span>
          <Select value={String(den)} onValueChange={(value) => write(num, Number(value))}>
            <SelectTrigger aria-label={t("bootstrap.transportMeterUnit")} className="h-8 w-16" data-testid="transport-meter-unit" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TRANSPORT_METER_UNITS.map((unit) => <SelectItem key={unit} value={String(unit)}>{unit}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">{t("bootstrap.transportMeterHint")}</p>
      </PopoverContent>
    </Popover>
  );
}
