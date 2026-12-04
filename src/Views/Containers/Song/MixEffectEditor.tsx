import type { MixEffectEditorProps } from "@/Views/Models/Song/Interfaces/MixEffectEditorProps";

import { MixCompressorEditor } from "./MixCompressorEditor";
import { MixEffectParamsEditor } from "./MixEffectParamsEditor";
import { MixEqEditor } from "./MixEqEditor";

export function MixEffectEditor(props: MixEffectEditorProps)
{
  if (props.slot.kind === "eq") {
    return <MixEqEditor {...props} />;
  }

  if (props.slot.kind === "comp") {
    return <MixCompressorEditor {...props} />;
  }

  return <MixEffectParamsEditor {...props} />;
}
