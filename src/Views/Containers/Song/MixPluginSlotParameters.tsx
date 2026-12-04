import { usePluginSoundRevision } from "@/Views/Hooks/Plugins/usePluginSoundRevision";
import type { MixPluginSlotParametersProps } from "@/Views/Models/Song/Interfaces/MixPluginSlotParametersProps";

import { PluginParametersPanel } from "./PluginParametersPanel";

export function MixPluginSlotParameters({ editor, sound, place }: MixPluginSlotParametersProps)
{
  const revision = usePluginSoundRevision(editor, sound);

  return <PluginParametersPanel editor={editor} place={place} revision={revision} sound={sound} />;
}
