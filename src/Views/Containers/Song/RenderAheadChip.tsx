import { useTranslation } from "react-i18next";

import { useRenderAheadSnapshot } from "@/Views/Providers/RenderAhead/render-ahead-context";

export function RenderAheadChip()
{
  const { t } = useTranslation("home");
  const { done, total } = useRenderAheadSnapshot();

  if (total === 0 || done >= total) {
    return null;
  }

  return <span className="shrink-0 tabular-nums" data-testid="render-ahead-progress">{t("bootstrap.renderAhead.progress", { done, total })}</span>;
}
