import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { SoundRequestReader } from "@/Application/Audio/Models/SoundRequestReader";
import { SoundShelfSorter } from "@/Application/Audio/Models/SoundShelfSorter";
import { InstallableSounds } from "@/Application/Content/Models/InstallableSounds";
import { GearSearch } from "@/Application/Gear/Models/GearSearch";
import { PluginLibraryAssigner } from "@/Application/Plugins/Models/PluginLibraryAssigner";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";

import { FIND_SOUNDS_ALTERNATIVES, FIND_SOUNDS_PAGE, FIND_SOUNDS_PLUGIN_CANDIDATES } from "../../Config/FindSoundsConfig";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { SoundChoicePage } from "../../Interfaces/SoundChoicePage";
import { GearChoices } from "../../Models/GearChoices";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { ScratchSources } from "../../Models/ScratchSources";
import { SoundAlternatives } from "../../Models/SoundAlternatives";
import { SoundChoiceEntry } from "../../Models/SoundChoiceEntry";
import { SoundChoicePager } from "../../Models/SoundChoicePager";
import { SoundPresetEntry } from "../../Models/SoundPresetEntry";
import { SoundQualitySearch } from "../../Models/SoundQualitySearch";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class FindSoundsTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "find_sounds",
    description:
      "Search playable sounds by words: installed sample packs, built-in sounds and the user's plugins, in one list in quality order: up to 16 compact candidates (id, tier, about) varied across tiers, a count per tier and further pages (page=2); compare them and page before searching again with other words. Each result's tier says why it stands where it does: prepared (sounds the user made in a plugin and described, tagged project, or kept in the plugin sound library `plugin-library/<id>`, tagged library; set_sound copies one into the project), plugin (a preset of the user's plugins, `plugin/<plugin>/<preset>`; `rated` is the user's own mark — professional, good or basic — which the order already follows; judge an unmarked plugin by its name), recording (curated packs), user (the user's own sample libraries), modelled, gm (General MIDI), synth (built-in synths, last), unfinished (a plugin's default without a preset), effect (an effect plugin's preset: a chain insert, last unless effects are asked for). role=fx also returns recorded SFX one-shots (sfx/lib/…, oneShot: true), usable as a make_sfx base; a query about scratching (scratch, turntable, dj) adds scratchSources: the project's takes, generated samples and one-shots a scratch clip can play. Results carry an instrument's articulations (a plugin sound's with an articulation map too), a recording's playable range and tone chain and a kit's drum lanes, plus packs that would match once installed; verbose=true adds tags, descriptions, macros, ranges and chains. track=<id> lists what that track could switch to. source=amp or source=cab searches the user's amp captures and cabinet IRs (Neural Amp Modeler `.nam` files and `.wav` IRs) by amp, speaker, mic or folder words; put one on a track with set_sound amp/cab. details=true with sound=<id> tells one sound in full (a plugin sound: its parameters with their current values). Never imitate an acoustic request with a synth unless the user asks.",
    inputSchema: AgentToolValidation.objectSchema({
      query: { type: "string", description: "Free text matched against id, tags and description." },
      role: { type: "string", description: "Limit to one role: bass, pad, keys, lead, arp, drums or fx." },
      source: {
        type: "string",
        enum: ["sampled", "user", "synth", "plugin", "amp", "cab"],
        description:
          "sampled: recordings of real instruments (the user's own libraries among them); user: only the user's own sample libraries; synth: built-in generated sounds; plugin: the user's plugin sounds and presets only; amp/cab: the user's amp captures and cabinet IRs. Omit for all sounds in quality order.",
      },
      track: { type: "string", description: "A track or layer id: the sounds it could switch to instead of a search." },
      details: {
        type: "boolean",
        description:
          "With sound or effect: that one sound in full; a plugin's controls (settable parameters, its main controls first, at most 40 unless limit says more) with id, group, current value and its own text, to set (set_effects/set_sound params), bind (macro) or automate (automate) one; query narrows them by name.",
      },
      sound: { type: "string", description: "One sound id for details: a library id from find_sounds or browse_sounds, a plugin preset or a project plugin sound (`plugin/…`)." },
      effect: {
        type: "object",
        additionalProperties: false,
        required: ["track", "slot"],
        properties: {
          track: { type: "string", description: "The chain's owner: a track or layer, bus:<name> or master." },
          slot: { type: "string", description: "The slot's name, kind, plugin alias or position from 1." },
        },
        description: "For details: a plugin effect of an effect chain instead of sound.",
      },
      limit: { type: "integer", minimum: 1, maximum: FIND_SOUNDS_PAGE.maxLimit, description: `Results per page (default ${FIND_SOUNDS_PAGE.defaultLimit}).` },
      page: { type: "integer", minimum: 1, maximum: FIND_SOUNDS_PAGE.maxPage, description: "Page of the same search (from the summary), for more candidates before searching with other words." },
      verbose: { type: "boolean", description: "Full entries (tags, description, macros, range, chain) instead of compact ones." },
    }),
    validateFields: (input) => {
      if (input["query"] !== undefined && typeof input["query"] !== "string") {
        return "query must be a string";
      }

      if (input["role"] !== undefined && !AgentToolValidation.nonEmptyString(input["role"])) {
        return "role must be a non-empty string";
      }

      const limit = input["limit"];

      const source = input["source"];

      if (source !== undefined && (typeof source !== "string" || !["sampled", "user", "synth", "plugin", "amp", "cab"].includes(source))) {
        return "source must be sampled, user, synth, plugin, amp or cab";
      }

      if (input["details"] !== undefined && typeof input["details"] !== "boolean") {
        return "details must be a boolean";
      }

      if (input["details"] === true && !AgentToolValidation.nonEmptyString(input["sound"]) && (typeof input["effect"] !== "object" || input["effect"] === null)) {
        return "details needs sound (one sound id) or effect ({track, slot})";
      }

      if (input["track"] !== undefined && !AgentToolValidation.nonEmptyString(input["track"])) {
        return "track must be a track or layer id";
      }

      if (limit !== undefined && (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > FIND_SOUNDS_PAGE.maxLimit)) {
        return `limit must be an integer within 1..${FIND_SOUNDS_PAGE.maxLimit}`;
      }

      const searching = input["track"] === undefined && source !== "amp" && source !== "cab" && input["details"] !== true;

      if (!searching && (input["page"] !== undefined || input["verbose"] !== undefined)) {
        return "page and verbose are for word searches, not with track, details or source=amp|cab";
      }

      return MusicToolInput.number(input, "page", "page", { min: 1, max: FIND_SOUNDS_PAGE.maxPage, integer: true }) ?? MusicToolInput.boolean(input, "verbose", "verbose");
    },
  });

  private static effectSound(context: MusicToolContext, effect: unknown): string | null
  {
    if (typeof effect !== "object" || effect === null) {
      return null;
    }

    const { track, slot } = effect as { readonly track?: unknown; readonly slot?: unknown };
    const snapshot = context.snapshot();
    const chain = snapshot.ok ? ScoreParseMemo.parse(snapshot.score).effects.find((entry) => entry.target === track) : undefined;
    const index = FxParamTarget.slot(chain, String(slot));
    const found = typeof index === "string" ? undefined : chain?.slots[index];

    if (typeof index === "string") {
      return `error:${String(track)}: ${index}`;
    }

    return found?.kind === "plugin" && found.arg !== null ? `plugin/${found.arg}` : `error:${String(track)} slot ${String(slot)} is not a plugin effect.`;
  }

  private static async details(context: MusicToolContext, sound: string, filter: { readonly query: string; readonly limit?: number } = { query: "" }): Promise<NoDawToolOutcome>
  {
    const gearItem = context.gear?.library.item(sound);

    if (gearItem !== undefined) {
      return {
        ok: true,
        summary: GearSearch.describe(gearItem),
        data: { id: gearItem.id, name: gearItem.name, folder: gearItem.folder, about: GearSearch.facts(gearItem), amp: gearItem.amp, cab: gearItem.cab },
      };
    }

    if (!sound.startsWith("plugin/") && !PluginLibraryAssigner.isReference(sound)) {
      const preset = SoundPresetCatalog.available(context.contentLibrary()).find((candidate) => candidate.id === sound);

      if (preset === undefined) {
        return { ok: false, error: `Unknown sound \`${sound}\`; use an id from find_sounds or browse_sounds.` };
      }

      return { ok: true, summary: `${sound} on shelf ${SoundShelfSorter.path(preset)}.`, data: { ...SoundPresetEntry.of(preset), shelf: SoundShelfSorter.path(preset) } };
    }

    if (context.plugins === undefined) {
      return { ok: false, error: "No plugins are hosted here; details are for plugin sounds." };
    }

    try {
      const details = await context.plugins.details(sound, context.project(), filter);
      const articulations = details.articulations === undefined ? "" : `; articulations ${details.articulations.map((articulation) => articulation.name).join(", ")}`;
      const more = details.total !== undefined && details.total > details.params.length ? ` (${details.total - details.params.length} more: query or limit)` : "";

      return { ok: true, summary: `${details.params.length} controls of ${sound}${more}${articulations}.`, data: details };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...FindSoundsTool.definition,
      handle: async (input) => {
        const validation = FindSoundsTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        if (input["details"] === true) {
          const sound = FindSoundsTool.effectSound(context, input["effect"]) ?? String(input["sound"]);
          const filter = { query: typeof input["query"] === "string" ? input["query"] : "", ...(typeof input["limit"] === "number" ? { limit: input["limit"] } : {}) };

          return sound.startsWith("error:") ? { ok: false, error: sound.slice("error:".length) } : FindSoundsTool.details(context, sound, filter);
        }

        const query = typeof input["query"] === "string" ? input["query"] : "";
        const role = typeof input["role"] === "string" ? input["role"] : null;
        const limit = typeof input["limit"] === "number" ? input["limit"] : FIND_SOUNDS_PAGE.defaultLimit;

        if (typeof input["track"] === "string") {
          return SoundAlternatives.report(context, input["track"], typeof input["limit"] === "number" ? input["limit"] : FIND_SOUNDS_ALTERNATIVES);
        }

        const source = typeof input["source"] === "string" ? input["source"] : null;

        if (source === "amp" || source === "cab") {
          return GearChoices.outcome(context, source, query, limit);
        }

        const page = typeof input["page"] === "number" ? input["page"] : 1;

        return FindSoundsTool.search(context, { query, role, source, limit, page, verbose: input["verbose"] === true });
      },
    };
  }

  private static search(
    context: MusicToolContext,
    request: { readonly query: string; readonly role: string | null; readonly source: string | null; readonly limit: number; readonly page: number; readonly verbose: boolean },
  ): NoDawToolOutcome
  {
    const { query, role, source, limit, page } = request;
    const ranked = SoundQualitySearch.ranked(context, { text: query, role, source, plugins: FIND_SOUNDS_PLUGIN_CANDIDATES });
    const presets = ranked.filter((candidate) => candidate.entry.source === "plugin" && candidate.tier !== "prepared").length;
    const diverse = !SoundRequestReader.read(query, role).effects;
    const found = SoundChoicePager.page(ranked, { limit, page, diverse });
    const sounds = found.candidates.map((candidate) => (request.verbose ? candidate.entry : SoundChoiceEntry.of(candidate.entry)));

    context.plugins?.prioritize(found.candidates.filter((candidate) => candidate.entry.source === "plugin").map((candidate) => candidate.id));

    const ownOnly = source === "synth" || source === "plugin" || source === "user";
    const installable = ownOnly || page > 1 ? [] : InstallableSounds.search({ query, role, content: context.contentLibrary(), limit: 4 });

    return {
      ok: true,
      summary: FindSoundsTool.summary(found, { role, installable: installable.length, shown: sounds.length, limit, capped: presets >= FIND_SOUNDS_PLUGIN_CANDIDATES }),
      data: {
        sounds,
        ...(installable.length === 0 ? {} : { installable }),
        ...(ScratchSources.asked(query) ? { scratchSources: ScratchSources.list(context, query) } : {}),
        guidance:
          "Results are in quality order, varied across tiers: compare them and take the first that fits the part. A prepared sound or a sound of a plugin made for the instrument beats a recording; for acoustic instruments never fall back to a synth — when only a General MIDI preset (tier gm) fits, use it and say a curated pack would sound better. Installable packs are not on this computer: name them with their size and license and offer them (the user installs them in Settings → Content); never wait for or assume an install. details=true sound=<id> tells one in full; plugin macros are proposals, set_sound binds only those it hears change the sound.",
      },
    };
  }

  private static summary(
    found: SoundChoicePage,
    facts: { readonly role: string | null; readonly installable: number; readonly shown: number; readonly limit: number; readonly capped: boolean },
  ): string
  {
    const tiers = [...found.tiers].map(([tier, count]) => `${count} ${tier}`).join(", ");
    const atLeast = facts.capped ? "at least " : "";
    const matches = `${atLeast}${found.total} match${found.total === 1 ? "" : "es"}${facts.role === null ? "" : ` for role ${facts.role}`}${tiers === "" ? "" : ` (${tiers})`}`;
    const folded = found.folded === 0 ? "" : `; ${found.folded} near-duplicate${found.folded === 1 ? "" : "s"} folded`;
    const installable = facts.installable === 0 ? "" : `; ${facts.installable} installable pack${facts.installable === 1 ? "" : "s"}`;

    if (found.total === 0) {
      return `No sounds found${facts.role === null ? "" : ` for role ${facts.role}`}${installable}.`;
    }

    if (facts.shown === 0) {
      return `${matches}${folded}; nothing on page ${found.page} of ${found.pages}${installable}.`;
    }

    const first = (found.page - 1) * facts.limit + 1;
    const more = found.page < found.pages ? `: more with page=${found.page + 1}` : "";

    return `${matches}${folded}; showing ${first}–${first + facts.shown - 1}, page ${found.page} of ${found.pages}${more}${installable}.`;
  }
}
