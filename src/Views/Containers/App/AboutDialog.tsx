import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AppVersionLabel } from "@/Shared/Lib/Models/AppVersionLabel";
import { VstCompatibleLogo } from "@/Views/Components/App/VstCompatibleLogo";
import { Button } from "@/Views/Components/Ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/Views/Components/Ui/dialog";
import type { LegalDocumentKind } from "@/Views/Models/Legal/LegalDocuments";
import { LEGAL_COPYRIGHT_HOLDER, LEGAL_COPYRIGHT_YEAR, LEGAL_DOCUMENT_TITLES } from "@/Views/Models/Legal/LegalDocuments";

import { LegalDocumentDialog } from "./LegalDocumentDialog";

export function AboutDialog({
  version,
  onClose,
}: {
  readonly version: string;
  readonly onClose: () => void;
})
{
  const { t } = useTranslation("app");
  const [openDocument, setOpenDocument] = useState<LegalDocumentKind | null>(null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-sm" data-testid="about-dialog">
        <DialogHeader>
          <DialogTitle>{t("name")}</DialogTitle>
          <DialogDescription>{t("about.version", { version: AppVersionLabel.format(version) })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-muted-foreground">
            {t("about.copyright", { year: LEGAL_COPYRIGHT_YEAR, holder: LEGAL_COPYRIGHT_HOLDER })}
          </p>
          <p>{t("about.openSource")}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Button
              className="h-auto p-0"
              type="button"
              variant="link"
              onClick={() => setOpenDocument("license")}
            >
              {t("about.license")}
            </Button>
            <Button
              className="h-auto p-0"
              type="button"
              variant="link"
              onClick={() => setOpenDocument("notices")}
            >
              {t("about.thirdParty")}
            </Button>
            <Button
              className="h-auto p-0"
              data-testid="about-plugins-licenses"
              type="button"
              variant="link"
              onClick={() => setOpenDocument("plugins")}
            >
              {t("about.plugins")}
            </Button>
          </div>
          <VstCompatibleLogo />
        </div>
      </DialogContent>
      {openDocument !== null && (
        <LegalDocumentDialog
          kind={openDocument}
          title={t(LEGAL_DOCUMENT_TITLES[openDocument])}
          onClose={() => setOpenDocument(null)}
        />
      )}
    </Dialog>
  );
}
