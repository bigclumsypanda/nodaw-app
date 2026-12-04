import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import { TRANSPORT_BLACK_KEYS, TRANSPORT_KEY_FAMILIES, TRANSPORT_KEY_MODES, TRANSPORT_MODE_FAMILY, TRANSPORT_WHITE_KEYS } from "@/Views/Models/Song/Config/TransportHeaderConfig";
import { KeySpelling } from "@/Views/Models/Song/Models/KeySpelling";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export interface TransportKeyControlProps
{
  readonly tonic: string;
  readonly mode: string;
  readonly onChange: (key: { readonly keyTonic: string; readonly keyMode: string }) => void;
}

export function TransportKeyControl({ tonic, mode, onChange }: TransportKeyControlProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const pc = KeySpelling.pcOf(tonic);
  const family = TRANSPORT_MODE_FAMILY[mode] ?? mode;

  const pick = (nextPc: number, nextMode: string): void => {
    const keyTonic = KeySpelling.tonic(nextPc, nextMode);

    if (keyTonic !== tonic || nextMode !== mode) {
      onChange({ keyTonic, keyMode: nextMode });
    }
  };

  const pickMode = (next: string): void => {
    // A toggle group sends "" when the pressed item is clicked again; the mode stays.
    if (next !== "") {
      pick(pc, next);
    }
  };

  const modeName = (name: string): string => t(`bootstrap.keyMode.${name}`);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button aria-label={t("bootstrap.transportKeyLabel")} className="h-7 px-2 text-xs font-medium" data-testid="transport-key" disabled={locked} size="sm" variant="outline">
          {`${tonic} ${modeName(family)}`}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h4 className="text-sm font-semibold">{t("bootstrap.transportKeyTitle")}</h4>
          <span className="text-sm font-medium text-primary" data-testid="transport-key-current">{`${tonic} ${modeName(family)}`}</span>
        </div>
        <div className="relative h-20 select-none" data-testid="transport-key-keyboard">
          <div className="flex h-full gap-0.5">
            {TRANSPORT_WHITE_KEYS.map((white) => (
              <button
                key={white}
                aria-label={KeySpelling.tonic(white, mode)}
                aria-pressed={pc === white}
                className={cn(
                  "flex flex-1 items-end justify-center rounded-b-md border bg-background pb-1.5 text-xs font-medium transition-colors hover:bg-accent",
                  pc === white && "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
                )}
                data-testid={`transport-key-${white}`}
                type="button"
                onClick={() => pick(white, mode)}
              >
                {KeySpelling.tonic(white, mode)}
              </button>
            ))}
          </div>
          {TRANSPORT_BLACK_KEYS.map((black) => (
            <button
              key={black.pc}
              aria-label={KeySpelling.tonic(black.pc, mode)}
              aria-pressed={pc === black.pc}
              className={cn(
                "absolute top-0 flex h-12 w-[9%] -translate-x-1/2 items-end justify-center rounded-b-md bg-foreground pb-1 text-[10px] font-medium text-background shadow-sm transition-colors hover:bg-foreground/80",
                pc === black.pc && "bg-primary text-primary-foreground hover:bg-primary/90",
              )}
              data-testid={`transport-key-${black.pc}`}
              style={{ left: `${((black.after + 1) / TRANSPORT_WHITE_KEYS.length) * 100}%` }}
              type="button"
              onClick={() => pick(black.pc, mode)}
            >
              {KeySpelling.tonic(black.pc, mode)}
            </button>
          ))}
        </div>
        <ToggleGroup className="w-full" type="single" value={family} variant="outline" onValueChange={pickMode}>
          {TRANSPORT_KEY_FAMILIES.map((name) => (
            <ToggleGroupItem key={name} className="flex-1" data-testid={`transport-mode-${name}`} value={name}>
              {modeName(name)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{t("bootstrap.transportKeyModes")}</span>
          <ToggleGroup className="grid w-full grid-cols-3 gap-1" size="sm" spacing={1} type="single" value={family} variant="outline" onValueChange={pickMode}>
            {TRANSPORT_KEY_MODES.map((name) => (
              <ToggleGroupItem key={name} className="px-2 text-xs" data-testid={`transport-mode-${name}`} value={name}>
                {modeName(name)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <p className="text-xs text-muted-foreground">{t("bootstrap.transportKeyHint")}</p>
      </PopoverContent>
    </Popover>
  );
}
