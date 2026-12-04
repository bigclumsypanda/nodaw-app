import { EyeOff, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { SONG_METADATA_LIMITS } from "@/Domain/Project/Config/SongMetadataConfig";
import type { SongCreditSource } from "@/Domain/Project/Interfaces/SongCreditSource";
import type { SongCreditField } from "@/Domain/Project/Types/SongCreditField";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";
import { Button } from "@/Views/Components/Ui/button";
import { Field, FieldDescription, FieldLabel } from "@/Views/Components/Ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/Views/Components/Ui/input-group";

interface SongCreditFieldsProps
{
  readonly idPrefix: string;
  readonly fields: readonly SongCreditField[];
  readonly values: SongCredits;
  readonly inherited: Partial<Record<SongCreditField, SongCreditSource>>;
  readonly disabled: boolean;
  readonly copyrightPreview: string | null;
  readonly onChange: (field: SongCreditField, value: string) => void;
  readonly excluded?: readonly SongCreditField[];
  readonly onExclude?: (field: SongCreditField, leaveOut: boolean) => void;
}

export function SongCreditFields({ idPrefix, fields, values, inherited, disabled, copyrightPreview, onChange, excluded = [], onExclude }: SongCreditFieldsProps)
{
  const { t } = useTranslation("home");

  return (
    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {fields.map((field) => {
        const id = `${idPrefix}-${field}`;
        const value = values[field] ?? "";
        const leftOut = value === "" && excluded.includes(field);
        const fallback = leftOut ? undefined : inherited[field];
        const wide = field === "copyright" || field === "website";

        return (
          <Field key={field} className={wide ? "sm:col-span-2" : undefined}>
            <FieldLabel className="text-xs" htmlFor={id}>{t(`songMetadata.fields.${field}`)}</FieldLabel>
            <InputGroup className="h-8" data-disabled={disabled}>
              <InputGroupInput
                className="h-8 text-sm"
                data-testid={id}
                disabled={disabled}
                id={id}
                maxLength={SONG_METADATA_LIMITS.lineChars}
                placeholder={leftOut ? t("songMetadata.leftOut") : (fallback?.value ?? t(`songMetadata.placeholders.${field}`))}
                type={field === "website" ? "url" : "text"}
                value={value}
                onChange={(event) => onChange(field, event.target.value)}
              />
              {value === "" && fallback !== undefined && fallback.from !== "song" && (
                <InputGroupAddon align="inline-end" className="gap-1 text-[10px] font-normal">
                  {t(`songMetadata.from.${fallback.from}`)}
                  {onExclude !== undefined && (
                    <Button
                      aria-label={t("songMetadata.leaveOut", { field: t(`songMetadata.fields.${field}`) })}
                      className="size-6 text-muted-foreground"
                      data-testid={`${id}-leave-out`}
                      disabled={disabled}
                      size="icon"
                      title={t("songMetadata.leaveOutHint")}
                      type="button"
                      variant="ghost"
                      onClick={() => onExclude(field, true)}
                    >
                      <EyeOff aria-hidden="true" className="size-3.5" />
                    </Button>
                  )}
                </InputGroupAddon>
              )}
              {leftOut && onExclude !== undefined && (
                <InputGroupAddon align="inline-end">
                  <Button
                    aria-label={t("songMetadata.include", { field: t(`songMetadata.fields.${field}`) })}
                    className="size-6 text-muted-foreground"
                    data-testid={`${id}-include`}
                    disabled={disabled}
                    size="icon"
                    title={t("songMetadata.includeHint")}
                    type="button"
                    variant="ghost"
                    onClick={() => onExclude(field, false)}
                  >
                    <Undo2 aria-hidden="true" className="size-3.5" />
                  </Button>
                </InputGroupAddon>
              )}
            </InputGroup>
            {field === "copyright" && (
              <FieldDescription className="text-[11px]">
                {copyrightPreview === null ? t("songMetadata.copyrightHint") : t("songMetadata.copyrightPreview", { text: copyrightPreview })}
              </FieldDescription>
            )}
          </Field>
        );
      })}
    </div>
  );
}
