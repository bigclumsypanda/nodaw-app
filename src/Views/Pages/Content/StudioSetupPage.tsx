import { WandSparkles } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";
import { StudioSetupPanel } from "@/Views/Containers/Content/StudioSetupPanel";
import { useStudioSetup } from "@/Views/Providers/StudioSetup/studio-setup-context";

export function StudioSetupPage()
{
  const { t } = useTranslation("content");
  const setup = useStudioSetup();
  const refresh = setup?.refresh;

  useEffect(() => {
    refresh?.();
  }, [refresh]);

  return (
    <WorkspacePage description={t("studioSetup.description")} icon={WandSparkles} layout="sections" testId="studio-setup" title={t("studioSetup.title")}>
      {setup !== null && (
        <StudioSetupPanel
          answered={setup.answered}
          projectOpen={setup.projectOpen}
          freeBytes={setup.freeBytes}
          items={setup.items}
          names={setup.names}
          run={setup.run}
          onAbandon={setup.abandon}
          onCancel={setup.cancel}
          onDone={setup.done}
          onInstall={setup.install}
          onOpenLicence={setup.openLicence}
          onRetry={setup.retry}
          onSkip={setup.skip}
        />
      )}
    </WorkspacePage>
  );
}
