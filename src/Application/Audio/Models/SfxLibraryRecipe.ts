import { SFX_LIBRARY_PREFIX } from "@/Application/Content/Config/SfxLibraryConfig";

import { SFX_LIBRARY_VARIATION } from "../Config/SfxLibraryRecipeConfig";

export class SfxLibraryRecipe
{
  static isLibrarySound(reference: string): boolean
  {
    return reference.trim().startsWith(SFX_LIBRARY_PREFIX);
  }

  static text(sound: string): string
  {
    return `sample s sound=${sound.trim()} level=0.5 tune=0 start=0 keytrack=off | ${SFX_LIBRARY_VARIATION}`;
  }
}
