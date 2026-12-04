import type { DxParams } from "@/Application/Audio/Types/DxParams";

import type { SoundFmView } from "../Types/SoundFmView";

export interface SoundFmSectionProps
{
  readonly view: SoundFmView;
  readonly onChange: (params: DxParams) => void;
  readonly onEdit: () => void;
}
