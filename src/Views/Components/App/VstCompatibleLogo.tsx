import { useTranslation } from "react-i18next";

export function VstCompatibleLogo()
{
  const { t } = useTranslation("app");

  return <img alt={t("about.vstLogo")} className="shrink-0 bg-white select-none" data-testid="vst-compatible-logo" draggable={false} height={71} src="/legal/vst-compatible.png" width={76} />;
}
