import { describe, expect, it } from "vitest";

import { AGENT_SYSTEM_INSTRUCTIONS } from "@/Application/Agents/Config/AgentInstructions";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const BASE = [
  "song tempo=100 key=D:dorian meter=4/4 seed=7 gen=1",
  "form intro:4 A:8 B:8 B/calm:8 outro:4",
  "chords A: i7 | IV9 | i7 | bVII",
  "chords B: bIII | bVII | iv7 | V7sus4",
  "track pad sound=synth/warm-pad role=pad",
  "track bass sound=synth/sub-bass role=bass",
  "track drums sound=drum/kit-trap role=drums",
  "track lead sound=synth/saw-lead role=lead",
  "track gtr sound=synth/pluck role=keys",
  'drums A "k . s ."',
  "fx bass = sat drive=6",
];

const LINE_WORDS = ["song", "form", "section", "chords", "track", "layer", "macro", "mix", "master", "patch", "fx"];
const KIND_TRACKS: Readonly<Record<string, string>> = { chord: "gtr", line: "bass", melody: "lead", arp: "gtr", drums: "drums", notes: "lead" };

function examples(): string[]
{
  const spans = [...AGENT_SYSTEM_INSTRUCTIONS.matchAll(/`([^`]+)`/gu)].map((match) => match[1] ?? "");
  const template = (span: string): boolean => /<[a-z]|…|\.\.\.|=[\w.-]+\|/u.test(span.replace(/"[^"]*"/gu, ""));
  const lines: string[] = [];

  for (const span of spans.filter((text) => !template(text))) {
    const first = span.split(" ")[0] ?? "";

    if ((LINE_WORDS.includes(first) || /^[a-z]+ [A-Z][\w#,/@]* /u.test(span)) && span.includes(" ")) {
      lines.push(span);
      continue;
    }

    const track = KIND_TRACKS[first];

    if (track !== undefined && span.includes(" ")) {
      lines.push(`${track} A ${span}`);
    }
  }

  return lines;
}

describe("agent instructions examples", () => {
  it("parse and expand without a diagnostic", () => {
    const lines = examples();

    const problems = lines.flatMap((line) => {
      const score = ScoreParser.parse({ text: [...BASE, line].join("\n") });

      return ExpansionEngine.expand(score).diagnostics.map((diagnostic) => `${line}: ${diagnostic.message}`);
    });

    expect(lines.some((line) => line.startsWith("patch "))).toBe(true);
    expect(lines.length).toBeGreaterThan(15);
    expect(problems).toEqual([]);
  });
});
