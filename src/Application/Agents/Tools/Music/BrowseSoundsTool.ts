import type { SoundShelfListing } from "@/Application/Audio/Interfaces/SoundShelfListing";

import { BROWSE_SOUNDS_PAGE } from "../../Config/BrowseSoundsConfig";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { SoundShelves } from "../../Models/SoundShelves";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class BrowseSoundsTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "browse_sounds",
    description:
      "Browse what this computer can play, like folders: no path lists the shelves (drums, keys, guitars, strings, winds, synths, sfx… and plugins); a shelf lists its inner shelves; an inner shelf lists its sounds (id, name, source, one line). Plugins: plugins/instruments/<plugin>, plugins/effects/<kind> (eq, dynamics, reverb, delay, modulation, distortion…). The user's amp captures and cabinet IRs: amp, cab. Use it to see the options before choosing a sound or an effect; find_sounds details=true sound=<id> tells one in full.",
    inputSchema: AgentToolValidation.objectSchema({
      path: { type: "string", description: "Shelf path from the overview or a listing, e.g. `keys`, `keys/electric-pianos`, `plugins/effects/reverb`. Omit for the top." },
      offset: { type: "integer", minimum: 0, description: "First sound of the page (from `next`)." },
      limit: { type: "integer", minimum: 1, maximum: BROWSE_SOUNDS_PAGE.maxLimit, description: `Sounds per page (default ${BROWSE_SOUNDS_PAGE.defaultLimit}).` },
    }),
    validateFields: (input) =>
      MusicToolInput.string(input, "path", "path", { max: 160 })
        ?? MusicToolInput.number(input, "offset", "offset", { min: 0, integer: true })
        ?? MusicToolInput.number(input, "limit", "limit", { min: 1, max: BROWSE_SOUNDS_PAGE.maxLimit, integer: true }),
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...BrowseSoundsTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = BrowseSoundsTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const path = typeof input["path"] === "string" ? input["path"] : "";
        const offset = typeof input["offset"] === "number" ? input["offset"] : 0;
        const limit = typeof input["limit"] === "number" ? input["limit"] : BROWSE_SOUNDS_PAGE.defaultLimit;
        const shelves = SoundShelves.of(context);
        const listing = shelves.browse(path, { offset, limit });

        if (listing === null) {
          const top = shelves.browse("", { offset: 0, limit });
          const known = top?.kind === "shelves" ? top.shelves.map((shelf) => shelf.path).join(", ") : "";

          return { ok: false, error: `No shelf \`${path}\`. Top shelves: ${known}. Use a path from a listing.` };
        }

        return { ok: true, summary: BrowseSoundsTool.summary(listing), data: listing };
      }),
    };
  }

  private static summary(listing: SoundShelfListing): string
  {
    const where = listing.path === "" ? "the library" : `\`${listing.path}\``;

    if (listing.kind === "shelves") {
      return `${listing.shelves.length} shelves in ${where}.`;
    }

    const shown = `${listing.offset + 1}–${listing.offset + listing.sounds.length} of ${listing.total}`;

    return listing.sounds.length === 0 ? `No sounds in ${where}.` : `Sounds ${shown} in ${where}${listing.next === null ? "" : `; more with offset=${listing.next}`}.`;
  }
}
