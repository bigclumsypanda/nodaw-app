import { Hourglass, Shapes, Star } from "lucide-react";
import { useTranslation } from "react-i18next";

export function PluginChoiceGuide()
{
  const { t } = useTranslation("plugins");

  const entries = [
    { key: "rating", icon: Star },
    { key: "uses", icon: Shapes },
    { key: "wait", icon: Hourglass },
  ] as const;

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 px-4 py-3" data-testid="plugins-guide">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-semibold">{t("guide.title")}</h3>
        <p className="text-sm text-muted-foreground">{t("guide.description")}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {entries.map(({ key, icon: Icon }) => (
          <div key={key} className="flex gap-2.5">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{t(`guide.${key}.title`)}</span>
              <p className="text-sm text-muted-foreground">{t(`guide.${key}.text`)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
