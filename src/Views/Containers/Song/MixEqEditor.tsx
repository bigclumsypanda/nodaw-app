import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { FxEqBandDef, FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { Button } from "@/Views/Components/Ui/button";
import { Switch } from "@/Views/Components/Ui/switch";
import { cn } from "@/Views/Lib/Cn/cn";
import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { FineDrag } from "@/Views/Lib/Drag/FineDrag";
import { MIX_EQ_BAND_COLORS, MIX_EQ_VIEW, MIX_EQ_WHEEL_COMMIT_MS } from "@/Views/Models/Song/Config/MixEffectsConfig";
import type { MixEffectEditorProps } from "@/Views/Models/Song/Interfaces/MixEffectEditorProps";
import { EqBandDrag } from "@/Views/Models/Song/Models/EqBandDrag";
import { EqResponse } from "@/Views/Models/Song/Models/EqResponse";
import { FxParamFormat } from "@/Views/Models/Song/Models/FxParamFormat";

import { MixEqBandRow } from "./MixEqBandRow";
import { MixEqSpectrum } from "./MixEqSpectrum";

export function MixEqEditor({ track, slot, index, telemetry, meterSlot, disabled, onChange }: MixEffectEditorProps)
{
  const { t } = useTranslation("home");
  const svg = useRef<SVGSVGElement | null>(null);
  const [draft, setDraft] = useState<FxSlotDef | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const fine = useRef<FineDrag | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = draft ?? slot;
  const frequencies = [100, 1000, 10_000];
  const tapped = meterSlot >= 0;

  useEffect(() => {
    if (!tapped) {
      return undefined;
    }

    telemetry.spectrum.tap({ track, slot: index });

    return () => telemetry.spectrum.tap(null);
  }, [index, tapped, telemetry, track]);

  const position = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const box = svg.current?.getBoundingClientRect();

    if (box === undefined || box.width === 0) {
      return { x: 0, y: 0 };
    }

    return { x: ((event.clientX - box.left) / box.width) * MIX_EQ_VIEW.width, y: ((event.clientY - box.top) / box.height) * MIX_EQ_VIEW.height };
  };

  const bands = (next: readonly FxEqBandDef[]): void => {
    onChange({ bands: [...next] });
  };

  const widen = (at: number, deltaY: number): void => {
    const next = { ...shown, bands: EqBandDrag.widened(shown.bands, at, deltaY) };

    setDraft(next);
    clearTimeout(wheelTimer.current);

    wheelTimer.current = setTimeout(() => {
      onChange({ bands: [...next.bands] });
      setDraft(null);
    }, MIX_EQ_WHEEL_COMMIT_MS);
  };

  const end = (): void => {
    if (draft !== null) {
      onChange({ bands: [...draft.bands] });
    }

    setDraft(null);
    setDragging(null);
    fine.current = null;
  };

  const color = (at: number): string => MIX_EQ_BAND_COLORS[at % MIX_EQ_BAND_COLORS.length] ?? "var(--primary)";
  const pointY = (band: FxEqBandDef): number => EqResponse.y(band.shape === "lowcut" || band.shape === "highcut" ? 0 : band.gainDb);
  const describe = (band: FxEqBandDef): string => `${FxParamFormat.hertz(band.hz)} · ${band.gainDb > 0 ? "+" : ""}${band.gainDb.toFixed(1)} dB · Q ${band.q.toFixed(2)}`;
  const picked = selected === null ? undefined : shown.bands[selected];

  const add = (): void => {
    const next = EqBandDrag.added(slot.bands, { x: EqResponse.x(1000), y: MIX_EQ_VIEW.height / 2 });

    if (next.length > slot.bands.length) {
      setSelected(next.length - 1);
      bands(next);
    }
  };

  return (
    <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,40rem)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        <svg
          ref={svg}
          aria-label={t("bootstrap.fx.kind.eq")}
          className="w-full touch-none rounded bg-muted/40"
          data-testid="mix-fx-eq-curve"
          role="img"
          viewBox={`0 0 ${MIX_EQ_VIEW.width} ${MIX_EQ_VIEW.height}`}
          onDoubleClick={(event) => {
            if (!disabled) {
              setSelected(slot.bands.length);
              bands(EqBandDrag.added(slot.bands, position(event)));
            }
          }}
          onPointerCancel={end}
          onPointerMove={(event) => {
            if (dragging !== null) {
              setDraft({ ...shown, bands: EqBandDrag.moved(shown.bands, dragging, position(fine.current?.move(event) ?? event)) });
            }
          }}
          onPointerUp={end}
        >
          {tapped && <MixEqSpectrum spectrum={telemetry.spectrum} />}
          <line className="stroke-border" x1={0} x2={MIX_EQ_VIEW.width} y1={MIX_EQ_VIEW.height / 2} y2={MIX_EQ_VIEW.height / 2} />
          {frequencies.map((hz) => (
            <g key={hz}>
              <line className="stroke-border/60" x1={EqResponse.x(hz)} x2={EqResponse.x(hz)} y1={0} y2={MIX_EQ_VIEW.height} />
              <text className="fill-muted-foreground text-[10px]" x={EqResponse.x(hz) + 3} y={MIX_EQ_VIEW.height - 4}>{FxParamFormat.hertz(hz)}</text>
            </g>
          ))}
          <path className="fill-none stroke-primary" d={EqResponse.path(shown)} strokeWidth={2} />
          {shown.bands.map((band, at) => (
            <g
              key={at}
              aria-label={`${t("bootstrap.fx.eqBand", { index: at + 1 })}: ${describe(band)}`}
              className="cursor-grab transition-opacity hover:opacity-80 active:cursor-grabbing"
              data-testid={`mix-fx-eq-point-${at}`}
              onContextMenu={(event) => {
                event.preventDefault();

                if (!disabled) {
                  bands(EqBandDrag.reshaped(slot.bands, at));
                }
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => {
                setSelected(at);

                if (!disabled) {
                  event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
                  DragFocus.follow(event.currentTarget, event);
                  fine.current = new FineDrag(event);
                  setDragging(at);
                }
              }}
              onWheel={(event) => {
                if (!disabled) {
                  widen(at, event.deltaY);
                }
              }}
            >
              <title>{`${t("bootstrap.fx.eqBand", { index: at + 1 })} · ${t(`bootstrap.fx.eqShape.${band.shape}`)} · ${describe(band)}`}</title>
              <circle
                className={cn("stroke-background", selected === at && "stroke-foreground")}
                cx={EqResponse.x(band.hz)}
                cy={pointY(band)}
                r={selected === at ? 10 : 9}
                strokeWidth={selected === at ? 2.5 : 2}
                style={{ fill: color(at) }}
              />
              <text className="pointer-events-none fill-white text-[10px] font-semibold" dominantBaseline="central" textAnchor="middle" x={EqResponse.x(band.hz)} y={pointY(band)}>
                {at + 1}
              </text>
            </g>
          ))}
          {picked !== undefined && selected !== null && (
            <text
              className="pointer-events-none fill-foreground text-[10px] font-medium"
              data-testid="mix-fx-eq-readout"
              textAnchor={EqResponse.x(picked.hz) > MIX_EQ_VIEW.width * 0.75 ? "end" : "start"}
              x={EqResponse.x(picked.hz) + (EqResponse.x(picked.hz) > MIX_EQ_VIEW.width * 0.75 ? -14 : 14)}
              y={pointY(picked) < 30 ? pointY(picked) + 24 : pointY(picked) - 14}
            >
              {describe(picked)}
            </text>
          )}
        </svg>
        <p className="text-[11px] text-muted-foreground">{t("bootstrap.fx.eqHint")}</p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
          {(["hp", "lp"] as const).map((name) => {
            const value = slot.params[name];

            return (
              <div key={name} className="flex items-end gap-2">
                <Switch
                  aria-label={t("bootstrap.fx.eqCut", { name: t(`bootstrap.fx.param.${name}`) })}
                  checked={value !== undefined}
                  disabled={disabled}
                  size="sm"
                  onCheckedChange={(on) => onChange({ params: EqBandDrag.cut(slot.params, name, on) })}
                />
                <div className="flex-1">
                  <ValueSlider
                    ariaLabel={t(`bootstrap.fx.param.${name}`)}
                    disabled={disabled || value === undefined}
                    format={(value) => FxParamFormat.hertz(10 ** value)}
                    label={t(`bootstrap.fx.param.${name}`)}
                    max={Math.log10(20_000)}
                    min={Math.log10(20)}
                    step={0.005}
                    value={Math.log10(value ?? (name === "hp" ? 80 : 12_000))}
                    onCommit={(log) => onChange({ params: { ...slot.params, [name]: Math.round(10 ** log) } })}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="mix-fx-eq-bands">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">{t("bootstrap.fx.eqBands")}</span>
          <Button className="h-7 gap-1 px-2 text-xs" data-testid="mix-fx-eq-add" disabled={disabled} size="sm" type="button" variant="outline" onClick={add}>
            <Plus aria-hidden className="size-3.5" />
            {t("bootstrap.fx.eqAddBand")}
          </Button>
        </div>
        {slot.bands.length === 0 && <p className="text-xs text-muted-foreground">{t("bootstrap.fx.eqNoBands")}</p>}
        {slot.bands.map((band, at) => (
          <MixEqBandRow
            key={at}
            band={band}
            color={color(at)}
            disabled={disabled}
            index={at}
            selected={selected === at}
            onChange={(patch) => bands(EqBandDrag.changed(slot.bands, at, patch))}
            onRemove={() => {
              setSelected(null);
              bands(slot.bands.filter((_, other) => other !== at));
            }}
            onSelect={() => setSelected(at)}
          />
        ))}
      </div>
    </div>
  );
}
