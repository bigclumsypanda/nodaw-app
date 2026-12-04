import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";

export class SoundEffectsOverview
{
  static line(content: ContentLookup, libraryCount: number): string
  {
    const library = libraryCount === 0 ? "none yet in the user's library" : `${libraryCount} in the user's library (find_sounds role=fx; set_sound copies one into the project)`;

    return `Sound effects: ${library}; make_sfx keeps what it makes there. ${SoundEffectsOverview.generation(content)}`;
  }

  private static generation(content: ContentLookup): string
  {
    if (content.soundGenerationOn()) {
      return "AI sound generation is on: make_sfx `generate` makes new sounds from a description.";
    }

    if (content.model("sfx-generator") !== null) {
      return "AI sound generation is installed but off: the user turns it on on the Effects page or in Settings; meanwhile make_sfx builds effects from recipes and the catalog.";
    }

    if (content.obtainable("sfx-generator")) {
      return "AI sound generation is not installed: the user installs Stable Audio 3 Small SFX from the Effects page; meanwhile make_sfx builds effects from recipes and the catalog.";
    }

    return "make_sfx builds effects from recipes and the catalog.";
  }
}
