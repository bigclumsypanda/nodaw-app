import { useMemo, useState } from "react";

import { StudioSetupPlanner } from "@/Application/Content/Models/StudioSetupPlanner";
import type { StudioSetupPreset } from "@/Application/Content/Types/StudioSetupPreset";
import { STUDIO_SETUP_GROUPS } from "@/Views/Models/Content/Config/StudioSetupConfig";
import type { StudioSetupChooserProps } from "@/Views/Models/Content/Interfaces/StudioSetupChooserProps";

import { StudioSetupGroupSection } from "./StudioSetupGroupSection";
import { StudioSetupInstallBar } from "./StudioSetupInstallBar";
import { StudioSetupPresetPicker } from "./StudioSetupPresetPicker";

export function StudioSetupChooser({ items, freeBytes, answered, onInstall, onSkip, onOpenLicence }: StudioSetupChooserProps)
{
  const [preset, setPreset] = useState<StudioSetupPreset>("recommended");
  const [custom, setCustom] = useState<ReadonlySet<string>>(new Set());
  const [accepted, setAccepted] = useState(false);
  const selected = useMemo(() => (preset === "custom" ? custom : StudioSetupPlanner.selection(items, preset)), [custom, items, preset]);
  const terms = StudioSetupPlanner.terms(items, selected);

  const toggle = (keys: readonly string[], checked: boolean): void => {
    const next = new Set(selected);

    for (const key of keys) {
      if (checked) {
        next.add(key);
      } else {
        next.delete(key);
      }
    }

    setCustom(next);
    setPreset("custom");
  };

  return (
    <>
      <StudioSetupPresetPicker items={items} preset={preset} onPresetChange={setPreset} />
      {STUDIO_SETUP_GROUPS.map((group) => (
        <StudioSetupGroupSection
          key={group}
          group={group}
          items={items.filter((item) => item.group === group)}
          selected={selected}
          onOpenLicence={onOpenLicence}
          onToggle={toggle}
        />
      ))}
      <StudioSetupInstallBar
        accepted={accepted}
        answered={answered}
        freeBytes={freeBytes}
        terms={terms}
        totals={StudioSetupPlanner.totals(items, selected)}
        onAcceptedChange={setAccepted}
        onInstall={() => onInstall(items.filter((item) => selected.has(item.key)).map((item) => item.key), terms.length > 0)}
        onSkip={onSkip}
      />
    </>
  );
}
