import type { TFunction } from "i18next";

import type { ExportActivity } from "../Types/ExportActivity";

export class ExportStepLabel
{
  static of(t: TFunction, activity: Extract<ExportActivity, { state: "running" }>): string
  {
    if (activity.phase === "mixing") {
      return t("bootstrap.exportProgress.mixing");
    }

    if (activity.fraction === null) {
      return t("bootstrap.exportProgress.preparing");
    }

    const percent = Math.round(activity.fraction * 100);

    return activity.pass > 1 ? t("bootstrap.exportProgress.renderingPass", { percent, pass: activity.pass }) : t("bootstrap.exportProgress.rendering", { percent });
  }
}
