import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { FX_EQ_SHAPES } from "@/Domain/Music/Score/Config/FxKinds";
import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { InstrumentGlyphIcon } from "@/Views/Components/Instruments/InstrumentGlyphIcon";
import { Button } from "@/Views/Components/Ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import { EQ_SHAPE_GLYPHS } from "@/Views/Models/Song/Config/EqShapeGlyphs";
import { MIX_EQ_GAIN_TICKS, MIX_EQ_HZ_TICKS } from "@/Views/Models/Song/Config/MixEffectsConfig";
import type { MixEqBandRowProps } from "@/Views/Models/Song/Interfaces/MixEqBandRowProps";
import { FxParamFormat } from "@/Views/Models/Song/Models/FxParamFormat";

export function MixEqBandRow({ band, index, color, selected, disabled, onSelect, onChange, onRemove }: MixEqBandRowProps)
{
  const { t } = useTranslation("home");
  const name = t("bootstrap.fx.eqBand", { index: index + 1 });
  const cut = band.shape === "lowcut" || band.shape === "highcut";

  return (
    <div
      className={cn(
        "grid cursor-pointer grid-cols-[auto_auto_1fr_1fr_1fr_auto] items-end gap-2 rounded-md border border-transparent px-1.5 py-1 transition-colors hover:bg-accent/30",
        selected && "border-border bg-accent/50 hover:bg-accent/50",
      )}
      data-selected={selected}
      data-testid={`mix-fx-eq-band-${index}`}
      onPointerDown={onSelect}
    >
      <button
        aria-label={t("bootstrap.fx.eqBandSelect", { index: index + 1 })}
        aria-pressed={selected}
        className="mb-0.5 flex size-6 items-center justify-center rounded-full text-[11px] font-semibold text-white transition-shadow outline-none hover:ring-2 hover:ring-ring/40 focus-visible:ring-2 focus-visible:ring-ring"
        style={{ background: color }}
        type="button"
        onClick={onSelect}
      >
        {index + 1}
      </button>
      <ToggleGroup
        aria-label={name}
        className="mb-0.5"
        disabled={disabled}
        size="sm"
        spacing={0}
        type="single"
        value={band.shape}
        variant="outline"
        onValueChange={(shape) => {
          const chosen = FX_EQ_SHAPES.find((entry) => entry === shape);

          if (chosen !== undefined) {
            onChange({ shape: chosen });
          }
        }}
      >
        {FX_EQ_SHAPES.map((shape) => (
          <ToggleGroupItem
            key={shape}
            aria-label={t(`bootstrap.fx.eqShape.${shape}`)}
            className="size-7 px-0 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
            data-testid={`mix-fx-eq-shape-${index}-${shape}`}
            title={t(`bootstrap.fx.eqShape.${shape}`)}
            value={shape}
          >
            <InstrumentGlyphIcon className="size-4" glyph={EQ_SHAPE_GLYPHS[shape]} />
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <ValueSlider
        ariaLabel={`${name} Hz`}
        disabled={disabled}
        format={(value) => FxParamFormat.hertz(10 ** value)}
        label="Hz"
        max={Math.log10(20_000)}
        min={Math.log10(20)}
        step={0.005}
        ticks={SliderTicks.labelled(MIX_EQ_HZ_TICKS.map((hz) => Math.log10(hz)), (log) => FxParamFormat.hertz(Math.round(10 ** log)))}
        value={Math.log10(band.hz)}
        onCommit={(log) => onChange({ hz: Math.round(10 ** log) })}
      />
      <ValueSlider
        ariaLabel={`${name} dB`}
        disabled={disabled || cut}
        format={(value) => `${value > 0 ? "+" : ""}${value.toFixed(1)} dB`}
        label="dB"
        max={24}
        min={-24}
        step={0.5}
        ticks={SliderTicks.decibels(MIX_EQ_GAIN_TICKS)}
        value={band.gainDb}
        onCommit={(gainDb) => onChange({ gainDb })}
      />
      <ValueSlider
        ariaLabel={`${name} Q`}
        disabled={disabled}
        format={(value) => value.toFixed(2)}
        label="Q"
        max={10}
        min={0.1}
        step={0.05}
        value={band.q}
        onCommit={(q) => onChange({ q })}
      />
      <Button aria-label={t("bootstrap.fx.eqRemoveBand", { index: index + 1 })} className="size-7" disabled={disabled} size="icon" variant="ghost" onClick={onRemove}>
        <X aria-hidden className="size-3.5" />
      </Button>
    </div>
  );
}
