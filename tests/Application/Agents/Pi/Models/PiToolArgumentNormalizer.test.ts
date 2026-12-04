import { describe, expect, it } from "vitest";

import { PiToolArgumentNormalizer } from "@/Application/Agents/Pi/Models/PiToolArgumentNormalizer";

const SCHEMA = {
  type: "object",
  properties: {
    layerId: { type: "string" },
    parentId: { type: ["string", "null"] },
    parameters: { type: "array" },
    attributes: { type: "object" },
    svg: { type: "string" },
  },
  required: ["layerId"],
  additionalProperties: false,
};

describe("PiToolArgumentNormalizer", () => {
  it("drops runtime-owned bookkeeping fields the model was told not to send", () => {
    const normalized = PiToolArgumentNormalizer.normalize({ layerId: "door", baseRevision: 3, operationId: "op-x", expected_revision: 1 }, SCHEMA);

    expect(normalized).toEqual({ layerId: "door" });
  });

  it("maps snake_case and kebab-case names onto schema properties", () => {
    const normalized = PiToolArgumentNormalizer.normalize({ layer_id: "door", "parent-id": null }, SCHEMA);

    expect(normalized).toEqual({ layerId: "door", parentId: null });
  });

  it("keeps the exact key when both spellings are sent", () => {
    const normalized = PiToolArgumentNormalizer.normalize({ layerId: "exact", layer_id: "alias" }, SCHEMA);

    expect(normalized).toEqual({ layerId: "exact" });
  });

  it("drops keys the schema does not know", () => {
    const normalized = PiToolArgumentNormalizer.normalize({ layerId: "door", colour: "red" }, SCHEMA);

    expect(normalized).toEqual({ layerId: "door" });
  });

  it("parses JSON strings only where the schema expects an array or object", () => {
    const normalized = PiToolArgumentNormalizer.normalize({
      layerId: "door",
      parameters: '[{"id":"door-color"}]',
      attributes: '{"fill":"#FF0000"}',
      svg: "[not parsed]",
    }, SCHEMA);

    expect(normalized).toEqual({
      layerId: "door",
      parameters: [{ id: "door-color" }],
      attributes: { fill: "#FF0000" },
      svg: "[not parsed]",
    });
  });

  it("leaves malformed or mismatched JSON strings for schema validation to report", () => {
    const normalized = PiToolArgumentNormalizer.normalize({ layerId: "door", parameters: '{"id":1}', attributes: "{broken" }, SCHEMA);

    expect(normalized).toEqual({ layerId: "door", parameters: '{"id":1}', attributes: "{broken" });
  });

  it("repairs a JSON array with a stray closing bracket at the end", () => {
    const normalized = PiToolArgumentNormalizer.normalize({ layerId: "door", parameters: '[{"section":"A","bars":4}]]' }, SCHEMA);

    expect(normalized).toEqual({ layerId: "door", parameters: [{ section: "A", bars: 4 }] });
  });

  it("moves a parameter written beside a nested `params` object into it", () => {
    const schema = {
      type: "object",
      properties: { clips: { type: "array", items: { type: "object", properties: { pattern: { type: "string" }, params: { type: "object" } }, additionalProperties: false } } },
    };

    const normalized = PiToolArgumentNormalizer.normalize({ clips: [{ pattern: "k . s .", hats: "h*8" }, { pattern: "k . s .", hats: "h*8", params: { ghost: 0.3, hats: "h*4" } }] }, schema);

    expect(normalized).toEqual({ clips: [{ pattern: "k . s .", params: { hats: "h*8" } }, { pattern: "k . s .", params: { ghost: 0.3, hats: "h*4" } }] });
  });

  it("reads another tool's name for a field its schema lists as an alias, before strays move into `params`", () => {
    const schema = {
      type: "object",
      properties: { sounds: { type: "array", items: { type: "object", properties: { track: { type: "string" }, preset: { type: "string", "x-aliases": ["sound"] }, params: { type: "object" } } } } },
    };

    expect(PiToolArgumentNormalizer.normalize({ sounds: [{ track: "drums", sound: "sfz/uzu-kits/electro" }] }, schema)).toEqual({ sounds: [{ track: "drums", preset: "sfz/uzu-kits/electro" }] });

    expect(PiToolArgumentNormalizer.normalize({ sounds: [{ track: "pad", preset: "synth/warm-pad", sound: "x" }] }, schema)).toEqual({
      sounds: [{ track: "pad", preset: "synth/warm-pad", params: { sound: "x" } }],
    });
  });

  it("passes non-object arguments through unchanged", () => {
    expect(PiToolArgumentNormalizer.normalize("oops", SCHEMA)).toBe("oops");
    expect(PiToolArgumentNormalizer.normalize(null, SCHEMA)).toBeNull();
  });

  it("reads a bare id as the object it stands for when an item takes one required key", () => {
    const schema = { type: "object", properties: { tracks: { type: "array", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, clear: { type: "boolean" } } } } } };

    expect(PiToolArgumentNormalizer.normalize({ tracks: ["fx", { id: "pad", clear: true }] }, schema)).toEqual({ tracks: [{ id: "fx" }, { id: "pad", clear: true }] });
  });
});
