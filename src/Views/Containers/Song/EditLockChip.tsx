import { Lock } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function EditLockChip()
{
  const { t } = useTranslation("home");
  const lock = useEditLock();

  if (!lock.locked) {
    return null;
  }

  const reason = lock.agent ? "agent" : "playback";

  return (
    <span
      aria-label={t(`editLock.${reason}`)}
      className="flex h-7 min-w-0 shrink animate-in items-center gap-1.5 rounded-md bg-muted px-2 text-xs text-muted-foreground fade-in-0 duration-150"
      data-testid="edit-lock"
      role="status"
      title={t(`editLock.${reason}Hint`)}
    >
      <Lock aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate @max-4xl:hidden">{t(`editLock.${reason}`)}</span>
    </span>
  );
}
