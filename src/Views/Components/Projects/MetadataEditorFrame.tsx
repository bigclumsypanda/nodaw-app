import { Check } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { cn } from "@/Views/Lib/Cn/cn";
import { SECTION_HEADING_TEXT } from "@/Views/Models/App/Config/SectionHeadingText";

interface MetadataEditorFrameProps
{
  readonly title: string;
  readonly description: string;
  readonly testId: string;
  readonly cover: ReactNode;
  readonly children: ReactNode;
  readonly error: string | null;
  readonly disabled: boolean;
  readonly className?: string;
  readonly onCancel: () => void;
  readonly onSave: () => void;
}

export function MetadataEditorFrame({ title, description, testId, cover, children, error, disabled, className, onCancel, onSave }: MetadataEditorFrameProps)
{
  const { t } = useTranslation("home");
  const root = useRef<HTMLFormElement>(null);

  useEffect(() => {
    root.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, []);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSave();
  };

  return (
    <form
      ref={root}
      className={cn("@container animate-in fade-in-0 slide-in-from-top-1 duration-200", className)}
      data-testid={testId}
      onKeyDown={(event) => event.key === "Escape" && onCancel()}
      onSubmit={submit}
    >
      <div className="grid gap-6 @2xl:grid-cols-[auto_minmax(0,1fr)]">
        {cover}
        <div className="flex min-w-0 flex-col gap-4">
          <header className="flex min-w-0 flex-col gap-0.5">
            <h4 className={cn("text-[11px]", SECTION_HEADING_TEXT)}>{title}</h4>
            <p className="text-xs text-muted-foreground">{description}</p>
          </header>
          {children}
        </div>
      </div>
      <footer className="mt-5 flex min-w-0 items-center gap-3 border-t pt-3">
        <p
          className={cn("min-w-0 flex-1 truncate text-[11px]", error === null ? "text-muted-foreground" : "text-destructive")}
          data-testid={`${testId}-message`}
          role={error === null ? undefined : "alert"}
          title={error ?? undefined}
        >
          {error ?? t("songMetadata.undoHint")}
        </p>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>{t("songs.cancel")}</Button>
        <Button data-testid={`${testId}-save`} disabled={disabled} size="sm" type="submit">
          <Check aria-hidden="true" />
          {t("songMetadata.save")}
        </Button>
      </footer>
    </form>
  );
}
