import { useTranslation } from "react-i18next";

import { MIX_COMPRESSOR_VIEW } from "@/Views/Models/Song/Config/MixEffectsConfig";
import type { MixEffectEditorProps } from "@/Views/Models/Song/Interfaces/MixEffectEditorProps";
import { CompressorCurve } from "@/Views/Models/Song/Models/CompressorCurve";

import { MixEffectParamsEditor } from "./MixEffectParamsEditor";
import { MixGainReductionMeter } from "./MixGainReductionMeter";

export function MixCompressorEditor(props: MixEffectEditorProps)
{
  const { t } = useTranslation("home");
  const { size } = MIX_COMPRESSOR_VIEW;

  return (
    <div className="flex gap-4">
      <div className="flex shrink-0 flex-col items-center gap-2">
        <svg aria-label={t("bootstrap.fx.kind.comp")} className="rounded bg-muted/40" data-testid="mix-fx-comp-curve" height={size} role="img" viewBox={`0 0 ${size} ${size}`} width={size}>
          <line className="stroke-border" x1={0} x2={size} y1={size} y2={0} />
          <path className="fill-none stroke-primary" d={CompressorCurve.path(props.slot)} strokeWidth={2} />
        </svg>
        {props.meterSlot >= 0 && <MixGainReductionMeter meterSlot={props.meterSlot} telemetry={props.telemetry} />}
      </div>
      <div className="min-w-0 flex-1">
        <MixEffectParamsEditor {...props} />
      </div>
    </div>
  );
}
