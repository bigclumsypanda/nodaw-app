import { useTranslation } from "react-i18next";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/Views/Components/Ui/alert-dialog";
import type { PackTermsDialogProps } from "@/Views/Models/Content/Interfaces/PackTermsDialogProps";

export function PackTermsDialog({ pack, open, onOpenChange, onAccept }: PackTermsDialogProps)
{
  const { t } = useTranslation("content");
  const acceptance = pack.acceptance;

  if (acceptance === undefined) {
    return null;
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid={`content-terms-${pack.id}`}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("terms.title", { name: pack.name })}</AlertDialogTitle>
          <AlertDialogDescription className="select-text text-xs leading-relaxed">{acceptance.summary}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="flex flex-col gap-1 text-xs">
          {acceptance.documents.map((document) => (
            <li key={document.url}>
              <a className="text-primary underline-offset-2 hover:underline" href={document.url} rel="noopener noreferrer" target="_blank">
                {document.title}
              </a>
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-muted-foreground">{t("terms.responsibility")}</p>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("pack.cancel")}</AlertDialogCancel>
          <AlertDialogAction data-testid={`content-terms-accept-${pack.id}`} onClick={onAccept}>
            {t("terms.accept")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
