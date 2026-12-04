import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { STYLE_CARDS } from "@/Application/Agents/Config/StyleCardsData";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const EXPECTED_IDS = [
  "lo-fi-hip-hop",
  "synthwave",
  "ambient",
  "chiptune",
  "orchestral-hybrid-trailer",
  "fantasy-exploration",
  "battle-action",
  "puzzle-casual",
  "horror-tension",
  "menu-theme",
  "jingle-stinger",
  "ui-sfx-set",
  "rock-band",
  "funk",
  "indie-pop",
  "jazz-trio",
  "soul-rnb",
  "world-folk",
];

const PRESET_TOKEN_PATTERN = /\b(?:synth|fm|wavetable|plaits|drum|sfx|patch)\/[a-z0-9][a-z0-9-]*/gu;

const TRACK_ROLES = ["bass", "pad", "keys", "lead", "arp", "drums", "fx"] as const;

const FORM_ENTRY_PATTERN = /^([^:]+):[1-9][0-9]*$/u;

const SAMPLED_REFERENCE_PATTERN = /\bsfz\/[a-z0-9-]+\/[a-z0-9-]+/gu;

type CatalogModule = { CONTENT_PACKS: readonly { instruments?: readonly { id: string; variants?: readonly { slug: string }[] }[] }[] };

describe("style cards", () => {
  it("lists the expected cards with unique ids and non-empty content", () => {
    const ids = STYLE_CARDS.map((card) => card.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...EXPECTED_IDS].sort());

    for (const card of STYLE_CARDS) {
      expect(card.name.length, card.id).toBeGreaterThan(0);
      expect(card.description.length, card.id).toBeGreaterThan(0);
      expect(card.description.length, card.id).toBeLessThanOrEqual(120);
      expect(card.body.length, card.id).toBeGreaterThanOrEqual(300);
      expect(card.body.length, card.id).toBeLessThanOrEqual(6_000);
    }
  });

  it("references only preset ids that exist in the catalog", () => {
    const known = new Set(SoundPresetCatalog.presets.map((preset) => preset.id));

    for (const card of STYLE_CARDS) {
      for (const token of card.body.match(PRESET_TOKEN_PATTERN) ?? []) {
        expect(known.has(token), `${card.id}: unknown preset \`${token}\``).toBe(true);
      }
    }
  });

  it("composes every card template into a score that parses without diagnostics", () => {
    const knownSounds = new Set(SoundPresetCatalog.presets.map((preset) => preset.id));

    for (const card of STYLE_CARDS) {
      const template = card.template;
      const songTokens = [`song tempo=${template.tempo} key=${template.key} meter=${template.meter}`];

      if (template.swing > 0) {
        songTokens.push(`swing=${template.swing}`);
      }

      songTokens.push("seed=1", "gen=1");

      const lines = [
        songTokens.join(" "),
        `form ${template.form.join(" ")}`,
        ...Object.entries(template.chords).map(([section, progression]) => `chords ${section}: ${progression}`),
        ...template.tracks.map((entry) => `track ${entry.id} sound=${entry.sound} role=${entry.role}`),
      ];

      const score = ScoreParser.parse({ text: lines.join("\n") });

      expect(score.diagnostics, `${card.id}: ${score.diagnostics.map((diagnostic) => diagnostic.message).join(" | ")}`).toEqual([]);

      expect(template.tracks.length, `${card.id}: track count`).toBeGreaterThanOrEqual(3);
      expect(template.tracks.length, `${card.id}: track count`).toBeLessThanOrEqual(5);

      const sections = new Set<string>();

      for (const entry of template.form) {
        const match = FORM_ENTRY_PATTERN.exec(entry);

        expect(match, `${card.id}: malformed form entry \`${entry}\``).not.toBeNull();
        sections.add(match?.[1] ?? "");
      }

      for (const section of sections) {
        expect(template.chords[section], `${card.id}: missing chords for \`${section}\``).toBeDefined();
      }

      const trackIds = template.tracks.map((entry) => entry.id);

      expect(new Set(trackIds).size, `${card.id}: duplicate track id`).toBe(trackIds.length);

      for (const entry of template.tracks) {
        expect(TRACK_ROLES, `${card.id}: unknown role \`${entry.role}\``).toContain(entry.role);
        expect(knownSounds.has(entry.sound), `${card.id}: unknown sound \`${entry.sound}\``).toBe(true);
      }
    }
  });

  it("names only recorded instruments the content catalog builds", async () => {
    const catalog = (await import(pathToFileURL(path.resolve("scripts/content/catalog/index.mjs")).href)) as CatalogModule;

    const known = new Set(catalog.CONTENT_PACKS.flatMap((pack) =>
      (pack.instruments ?? []).flatMap((instrument) => {
        const [packId, slug] = instrument.id.split("/");

        return [instrument.id, ...(instrument.variants ?? []).map((variant) => `${packId}/${slug === "clean" ? variant.slug : `${slug}-${variant.slug}`}`)];
      })
    ));

    for (const card of STYLE_CARDS) {
      for (const reference of card.body.match(SAMPLED_REFERENCE_PATTERN) ?? []) {
        expect(known.has(reference.slice("sfz/".length)), `${card.id}: unknown recording \`${reference}\``).toBe(true);
      }
    }
  });
});
