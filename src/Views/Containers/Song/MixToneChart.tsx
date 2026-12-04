import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Area, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";

import { ChartContainer } from "@/Views/Components/Ui/chart";
import { MIX_TONE_CHART_CONFIG } from "@/Views/Models/Song/Config/MixToneChartConfig";
import type { MixToneChartProps } from "@/Views/Models/Song/Interfaces/MixToneChartProps";
import { MixToneChartModel } from "@/Views/Models/Song/Models/MixToneChartModel";

export function MixToneChart({ master }: MixToneChartProps)
{
  const { t } = useTranslation("home");
  const rows = useMemo(() => MixToneChartModel.rows(master), [master]);

  return (
    <figure aria-label={t("bootstrap.mixToneChart")} className="flex flex-col gap-1" data-testid="mix-tone-chart">
      <ChartContainer className="aspect-auto h-28 w-full" config={MIX_TONE_CHART_CONFIG}>
        <ComposedChart data={rows} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" interval={2} tickLine={false} />
          <YAxis domain={MixToneChartModel.domain(rows)} tickCount={4} tickFormatter={(value: number) => String(Math.round(value))} tickLine={false} width={28} />
          <Area dataKey="band" fill="var(--color-band)" fillOpacity={0.25} isAnimationActive={false} stroke="none" type="monotone" />
          <Line connectNulls={false} dataKey="measured" dot={false} isAnimationActive={false} stroke="var(--color-measured)" strokeWidth={2} type="monotone" />
        </ComposedChart>
      </ChartContainer>
      <figcaption className="text-[11px] text-muted-foreground">
        {master.measuredBandsDb === null ? t("bootstrap.mixToneUnmeasured") : t("bootstrap.mixToneCaption", { target: master.reference ?? master.profile })}
      </figcaption>
    </figure>
  );
}
