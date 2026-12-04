import { WandSparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { useStudioSetup } from "@/Views/Providers/StudioSetup/studio-setup-context";

export function StudioSetupButton()
{
  const { t } = useTranslation("content");
  const setup = useStudioSetup();

  if (setup === null) {
    return null;
  }

  return (
    <Button data-testid="studio-setup-open" size="sm" variant="outline" onClick={setup.open}>
      <WandSparkles aria-hidden="true" className="size-3.5" />
      {t("studioSetup.open")}
    </Button>
  );
}
