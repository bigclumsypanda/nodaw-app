import { ChevronDown, FilePlus, FolderOpen, FolderPlus, RefreshCw } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { GearItem } from "@/Application/Gear/Interfaces/GearItem";
import { GearGroups } from "@/Application/Gear/Models/GearGroups";
import { GearSearch } from "@/Application/Gear/Models/GearSearch";
import { Button } from "@/Views/Components/Ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/Views/Components/Ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { GEAR_PICKER_SHOWN } from "@/Views/Models/Song/Config/SoundDrawerConfig";
import type { GearPickerProps } from "@/Views/Models/Song/Interfaces/GearPickerProps";
import { useGear } from "@/Views/Providers/Gear/gear-context";

export function GearPicker({ kind, label, disabled, onPick }: GearPickerProps)
{
  const { t } = useTranslation("home");
  const gear = useGear();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const snapshot = useSyncExternalStore((listener) => gear?.library.subscribe(listener) ?? (() => undefined), () => gear?.library.snapshot() ?? null);
  const items = useMemo(() => (snapshot === null ? [] : GearSearch.search(snapshot.items, { text: query, kind, limit: GEAR_PICKER_SHOWN })), [kind, query, snapshot]);

  const pick = (item: GearItem): void => {
    setOpen(false);
    onPick(item);
  };

  const addFiles = (): void => {
    void gear?.library.pickFiles().then((picked) => {
      const first = picked.find((item) => item.kind === kind);

      if (first !== undefined) {
        pick(first);
      }
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button aria-label={label} className="h-7 rounded-full px-2.5 text-xs font-normal" data-testid={`sound-gear-${kind}`} disabled={disabled} size="sm" variant="outline">
          <FolderOpen aria-hidden="true" />
          {t("bootstrap.soundGearLibrary")}
          <ChevronDown aria-hidden="true" className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(28rem,90vw)] p-0" data-testid={`gear-picker-${kind}`}>
        <Command shouldFilter={false}>
          <CommandInput placeholder={t("bootstrap.gearSearch")} value={query} onValueChange={setQuery} />
          <CommandList className="max-h-72">
            <CommandEmpty>{snapshot?.scanning === true ? t("bootstrap.gearScanning") : t("bootstrap.gearEmpty")}</CommandEmpty>
            {GearGroups.of(items).map((group) => (
              <CommandGroup key={group.heading} heading={group.heading}>
                {group.items.map((item) => (
                  <CommandItem key={item.id} className="flex flex-col items-start gap-0.5" value={item.id} onSelect={() => pick(item)}>
                    <span className="w-full truncate text-sm">{item.name}</span>
                    <span className="w-full truncate text-xs text-muted-foreground">{GearSearch.facts(item)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <CommandSeparator />
        </Command>
        <div className="flex flex-wrap items-center gap-1 p-1.5">
          <Button size="sm" variant="ghost" onClick={addFiles}>
            <FilePlus aria-hidden="true" />
            {t("bootstrap.gearAddFiles")}
          </Button>
          <Button disabled={snapshot?.scanning === true} size="sm" variant="ghost" onClick={() => void gear?.library.pickFolder()}>
            <FolderPlus aria-hidden="true" />
            {t("bootstrap.gearAddFolder")}
          </Button>
          <Button
            aria-label={t("bootstrap.gearOpenFolder")}
            className="ml-auto size-8"
            size="icon"
            title={t("bootstrap.gearOpenFolder")}
            variant="ghost"
            onClick={() => void gear?.library.openFolder()}
          >
            <FolderOpen aria-hidden="true" />
          </Button>
          <Button
            aria-label={t("bootstrap.gearRescan")}
            className="size-8"
            disabled={snapshot?.scanning === true}
            size="icon"
            title={t("bootstrap.gearRescan")}
            variant="ghost"
            onClick={() => void gear?.library.refresh()}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
