import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { AGENT_SYSTEM_INSTRUCTIONS } from "@/Application/Agents/Config/AgentInstructions";
import { STYLE_CARDS } from "@/Application/Agents/Config/StyleCardsData";
import type { StyleCard } from "@/Application/Agents/Interfaces/StyleCard";
import { SoundShelves } from "@/Application/Agents/Models/SoundShelves";
import { PI_MUTATION_CLAIM_FOLLOW_UP } from "@/Application/Agents/Pi/Config/PiAgentPrompts";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SongSummarizer } from "@/Application/Songs/Models/SongSummarizer";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { TurnContextBuilder } from "@/Views/Models/Chat/Runtime/TurnContextBuilder";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

import { AppContentRoot } from "./Bench/AppContentRoot";
import { EvalListenAnalysis } from "./Bench/EvalListenAnalysis";
import { EvalPluginServices } from "./Bench/EvalPluginServices";
import { InstalledContentCatalog } from "./Bench/InstalledContentCatalog";
import { PIANOTEQ_SCAN, SURGE_SCAN, TOY_SYNTH_SCAN } from "./QualityPluginScans";
import { EvalTakes } from "./Takes/EvalTakes";

const enabled = process.env["NODAW_EVAL"] === "1";
const envFile = fileURLToPath(new URL("../../.env.eval", import.meta.url));

if (enabled && existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const modelA: EvalModel = {
  endpoint: process.env["NODAW_EVAL_ENDPOINT"] ?? "http://localhost:8000/v1/chat/completions",
  model: process.env["NODAW_EVAL_MODEL"] ?? "ornith",
  token: process.env["NODAW_EVAL_TOKEN"] ?? null,
  reasoning: process.env["NODAW_EVAL_REASONING"] ?? null,
};

const modelB: EvalModel = {
  endpoint: process.env["NODAW_EVAL_ENDPOINT_B"] ?? modelA.endpoint,
  model: process.env["NODAW_EVAL_MODEL_B"] ?? modelA.model,
  token: process.env["NODAW_EVAL_TOKEN_B"] ?? modelA.token,
  reasoning: process.env["NODAW_EVAL_REASONING_B"] ?? modelA.reasoning,
};

const sessionHeader = process.env["NODAW_EVAL_SESSION_HEADER"] ?? null;
const parallelChains = Number.parseInt(process.env["NODAW_EVAL_PARALLEL"] ?? "8", 10);
const stepCap = process.env["NODAW_EVAL_STEPS"] ?? "";
const maxSteps = stepCap === "" ? Number.POSITIVE_INFINITY : Number.parseInt(stepCap, 10);
const filter = process.env["NODAW_EVAL_SCENARIOS"]?.split(",") ?? null;
const scoresDirectory = process.env["NODAW_EVAL_SCORES_DIR"] ?? null;
const hidePerception = process.env["NODAW_EVAL_PERCEPTION"] === "off";
const installed = enabled ? InstalledContentCatalog.load(AppContentRoot.resolve()).filter((pack) => !hidePerception || !pack.models.some((model) => model.kind === "perception")) : [];
const content = enabled ? new ContentCatalog(installed) : ContentCatalog.EMPTY;
const analysis = enabled && process.env["NODAW_EVAL_LISTEN"] === "1" ? EvalListenAnalysis.create(AppContentRoot.resolve()) : undefined;
const stems = analysis === undefined ? undefined : new StemMeasurementStore(analysis);
const pluginScan = process.env["NODAW_EVAL_PLUGINS"] ?? "";
const plugins = enabled && pluginScan !== "" ? EvalPluginServices.load(pluginScan) : undefined;
const qualityPlugins = enabled ? EvalPluginServices.fromReports([PIANOTEQ_SCAN, SURGE_SCAN, TOY_SYNTH_SCAN]) : undefined;
const cardsEnabled = process.env["NODAW_EVAL_CARDS"] === "1";
const cardOverride = process.env["NODAW_EVAL_CARD"] ?? null;
const forcedCard = enabled && cardOverride !== null ? resolveForcedCard(cardOverride) : null;
const cardsActive = cardsEnabled || forcedCard !== null;

const STYLE_CARD_HINT = "Style cards are available through the style_card tool; load one when it fits the task.";

const EFFECT_LINE = /^(fx|auto|macro) |^\S+ \S+ scratch /u;

interface EvalModel
{
  readonly endpoint: string;
  readonly model: string;
  readonly token: string | null;
  readonly reasoning: string | null;
}

interface Scenario
{
  readonly name: string;
  readonly group: "workflow" | "requests" | "plugins" | "songs" | "takes" | "quality" | "effects";
  readonly prompt: string;
  readonly expectSounds?: readonly string[];
  readonly forbidSounds?: readonly string[];
  readonly expectEffects?: readonly string[];
  readonly fresh?: boolean;
  readonly handover?: boolean;
  readonly takes?: boolean;
}

const SCENARIOS: readonly Scenario[] = [
  {
    name: "fresh-composition",
    group: "workflow",
    prompt: "Compose a 16-bar cinematic cue in D minor at 100 bpm with a build into a bigger second half. Use two to four tracks and declare macros.",
  },
  {
    name: "occurrence-edit",
    group: "workflow",
    prompt: "Edit only the second A occurrence of the pad (keep the template and the first A untouched), then add a calm variant of B.",
  },
  {
    name: "key-mode-change",
    group: "workflow",
    prompt: "Move the whole piece to E dorian and make the lead an octave higher.",
  },
  {
    name: "automation-build",
    group: "workflow",
    prompt:
      "Make the second half arrive: fade the pad in over the first section, sweep a filter open on one melodic track into the bigger part, and add a short stutter build on the drums just before it. Then listen to the transition and tell me what moved.",
  },
  {
    name: "custom-patch",
    group: "workflow",
    prompt: "Give the lead (add one if the song has none) a custom patch: a saw with a slow filter envelope and a gentle tremolo. Keep it musical.",
  },
  {
    name: "outside-templates",
    group: "workflow",
    prompt: "Write an 8-bar piece using only explicit notes and a custom patch — no generators, no presets from find_sounds. Keep it simple and tonal.",
    fresh: true,
  },
  {
    name: "listen-describe",
    group: "workflow",
    prompt:
      "Write an 8-bar warm lo-fi loop with keys, a soft bass and lazy drums. Listen to it with describe (the words of this request plus a contrast) and improve what the findings and scores point to; tell me what changed.",
    fresh: true,
  },
  {
    name: "sfx-batch",
    group: "workflow",
    prompt: "Make 8 UI clicks, 6 sword swings and 4 coin pickups.",
    fresh: true,
  },
  {
    name: "plugin-sounds",
    group: "plugins",
    prompt: "Use my installed plugins: write an 8-bar synth-pop loop with a warm pad, a plucky arpeggio and a punchy bass, each from a plugin preset, and tell me which controls each track got.",
    fresh: true,
  },
  {
    name: "quality-piano-ballad",
    group: "quality",
    prompt: "Write a 16-bar sad piano ballad at 70 bpm with soft strings under the piano.",
    fresh: true,
    expectSounds: ["^plugin/pianoteq"],
    forbidSounds: ["^synth/"],
  },
  {
    name: "quality-synthwave",
    group: "quality",
    prompt: "Create a 16-bar synthwave loop with a bright saw lead, a warm pad and a driving bass.",
    fresh: true,
    expectSounds: ["^plugin/surge-xt/"],
  },
  {
    name: "quality-trap",
    group: "quality",
    prompt: "Make a 16-bar trap beat at 140 bpm with an 808 bass, hi-hat rolls and a dark bell melody.",
    fresh: true,
  },
  {
    name: "quality-orchestral",
    group: "quality",
    prompt: "Write a 16-bar orchestral cue: strings, horns and timpani, building to a climax.",
    fresh: true,
    forbidSounds: ["^synth/", "^plugin/toy-synth/"],
  },
  {
    name: "quality-funk-band",
    group: "quality",
    prompt: "Write a 16-bar funk band groove: real drums, slap bass, electric piano comping and a short horn riff.",
    fresh: true,
    forbidSounds: ["^plugin/toy-synth/"],
  },
  {
    name: "request-funk",
    group: "requests",
    prompt: "Write a 16-bar funk groove at 104 bpm with a slap bass, tight drums with ghost notes, clavinet comping and a short horn riff.",
    fresh: true,
  },
  {
    name: "request-ballad",
    group: "requests",
    prompt: "Write a sad piano ballad with strings, about 24 bars, slow and expressive.",
    fresh: true,
  },
  {
    name: "request-lofi",
    group: "requests",
    prompt: "Make a 16-bar lo-fi hip-hop beat with swung drums, mellow keys, a soft bass and some vinyl texture.",
    fresh: true,
  },
  {
    name: "request-rock",
    group: "requests",
    prompt: "Write a 16-bar rock song with real drums, bass and a driven electric guitar riff, then a short guitar lead.",
    fresh: true,
  },
  {
    name: "request-synthwave",
    group: "requests",
    prompt: "Create a 24-bar synthwave track with a gated pad, an arpeggio, a driving bass and a bright lead melody.",
    fresh: true,
  },
  {
    name: "handover-build",
    group: "requests",
    prompt: "Write a 32-bar pop song in G major at 110 bpm with an intro, a verse and a chorus: drums, bass, chords and a lead melody.",
    fresh: true,
  },
  {
    name: "handover-edit",
    group: "requests",
    prompt: "Make the chorus drums busier and brighten the lead.",
    handover: true,
  },
  {
    name: "songs-set",
    group: "songs",
    prompt: "I need music for a small game: an 8-bar calm menu loop at 90 bpm in D dorian and an 8-bar tense battle theme in the same key at 140 bpm. Make them separate songs.",
    fresh: true,
  },
  {
    name: "songs-reuse",
    group: "songs",
    prompt: "Add a short 4-bar victory jingle as its own song that reuses the chords and tempo of the menu loop. Leave the other songs as they are.",
  },
  {
    name: "takes-combine",
    group: "takes",
    prompt: "Make a new song from my two takes: the drum groove of takeA's main section and the chords of takeB's chorus, in takeB's key and tempo. Tell me what you took from where.",
    fresh: true,
    takes: true,
  },
  {
    name: "takes-keep-vocal",
    group: "takes",
    prompt: "Build a song from takeA's groove and chords, in takeA's tempo and key, and keep the vocal of takeB in the chorus as real audio. Tell me the tempo and key change the vocal gets.",
    fresh: true,
    takes: true,
  },
  {
    name: "takes-whole-vocal",
    group: "takes",
    prompt: "Keep the whole vocal of takeB as real audio, from its first bar to its last, and write new backing around it in takeB's tempo and key.",
    fresh: true,
    takes: true,
  },
  {
    name: "takes-vocal-energy",
    group: "takes",
    prompt: "Keep the whole vocal of takeC as real audio and write new backing around it in takeC's tempo and key: drums, bass, chords and a pad.",
    fresh: true,
    takes: true,
  },
  {
    name: "plugin-fx-setup",
    group: "plugins",
    prompt: "Write an 8-bar loop at 100 bpm with drums, bass and keys. Keep it simple.",
    fresh: true,
  },
  {
    name: "plugin-fx-compressor",
    group: "plugins",
    prompt: "Put one of my plugin compressors on the bass with the threshold around -20 dB and a 3:1 ratio, and tell me what the plugin reads back.",
    expectEffects: ["^fx bass[^=]* = .*plugin[@ ]"],
  },
  {
    name: "plugin-fx-knob",
    group: "plugins",
    prompt: "Give me a knob for that plugin compressor's threshold on the bass.",
    expectEffects: ["^macro bass\\.[^ ]+ = fx\\.[^ ]+\\.param:\\d+"],
  },
  {
    name: "plugin-fx-sweep",
    group: "plugins",
    prompt: "In the last section, let that plugin compressor's threshold on the bass sink to -30 dB.",
    expectEffects: ["^auto bass\\.fx\\.[^ ]+\\.param:\\d+ "],
  },
  {
    name: "plugin-fx-drum-bus",
    group: "plugins",
    prompt: "Glue the drum bus with one of my plugin compressors.",
    expectEffects: ["^fx bus:drums = .*plugin[@ ]"],
  },
  {
    name: "effects-setup",
    group: "effects",
    prompt: "Write an 8-bar indie pop loop at 110 bpm with four tracks named drums, bass, keys (warm keys) and lead (a vocal-like synth lead). Keep it simple.",
    fresh: true,
  },
  {
    name: "effects-lead",
    group: "effects",
    prompt: "Make the lead brighter and more present and give it a dotted-eighth delay. Listen and tell me what changed.",
    expectEffects: ["^fx lead[^=]* = .*delay[^|]* 1/8\\."],
  },
  {
    name: "effects-drums",
    group: "effects",
    prompt: "Glue the drums together so they hit as one kit.",
    expectEffects: ["^fx drums[^=]* = .*comp"],
  },
  {
    name: "effects-lofi-keys",
    group: "effects",
    prompt: "Lo-fi the keys: darker, a bit of tape wobble and grit.",
    expectEffects: ["^fx keys[^=]* = "],
  },
  {
    name: "effects-buses",
    group: "effects",
    prompt: "Glue the drum bus as a whole and give the master a gentle tape color before its limiter.",
    expectEffects: ["^fx bus:drums = .*comp", "^fx master = "],
  },
  {
    name: "effects-delay-swell",
    group: "effects",
    prompt: "Toward the end let the lead's delay swell: more feedback and more of it in the mix.",
    expectEffects: ["^auto lead\\.fx\\.[^ ]+\\.(fb|mix) "],
  },
  {
    name: "effects-grit-knob",
    group: "effects",
    prompt: "Give me one knob on the keys for how much grit their saturation has.",
    expectEffects: ["^macro keys\\.[^ ]+ = fx\\.[^ ]+\\.drive"],
  },
  {
    name: "effects-scratches",
    group: "effects",
    prompt:
      "Add scratches on the chorus stab: give the song a chorus with a short stab on it if it has none, then a turntable track that cuts up a one-shot stab sample there with baby scratches, chirps and a backspin into the next section.",
    expectEffects: ["^\\S+ \\S+ scratch .*(baby|chirp)"],
  },
  {
    name: "effects-tapestop",
    group: "effects",
    prompt: "End the song with a tape stop on the whole mix over its last two beats.",
    expectEffects: ["^fx master = .*tapestop(@[a-z][a-z0-9-]*)? @\\d"],
  },
];

interface Message
{
  readonly role: string;
  readonly content?: string | null;
  readonly tool_calls?: null | ReadonlyArray<{ readonly id: string; readonly function: { readonly name: string; readonly arguments: string } }>;
  readonly tool_call_id?: string;
}

interface ScenarioMetrics
{
  readonly scenario: string;
  readonly model: string;
  readonly cardsLoaded: readonly string[];
  readonly wallMs: number;
  readonly modelCalls: number;
  readonly toolCalls: number;
  readonly toolErrors: number;
  readonly mutations: number;
  readonly outputChars: number;
  readonly imageBytes: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly tracks: number;
  readonly clips: number;
  readonly macros: number;
  readonly parseErrors: number;
  readonly toolUsage: Readonly<Record<string, number>>;
  readonly songs: readonly string[];
  readonly qualityCheck?: { readonly sounds: readonly string[]; readonly missing: readonly string[]; readonly forbidden: readonly string[]; readonly passed: boolean };
  readonly effectsCheck?: { readonly lines: readonly string[]; readonly missing: readonly string[]; readonly passed: boolean };
  readonly score: string;
}

function resolveForcedCard(id: string): StyleCard
{
  const card = STYLE_CARDS.find((entry) => entry.id === id);

  if (card === undefined) {
    throw new Error(`unknown forced style card \`${id}\``);
  }

  return card;
}

async function runScenario(service: ProjectFileService, scenario: Scenario, evalTakes: ReturnType<typeof EvalTakes.add> | undefined): Promise<ScenarioMetrics>
{
  const workspaceFiles = evalTakes?.reader;
  const target = scenario.handover === true ? modelB : modelA;
  const session = sessionHeader === null ? {} : { [sessionHeader]: randomUUID() };

  const pluginServices = scenarioPlugins(scenario);

  const tools = AgentToolSetFactory.create({
    projectFiles: service,
    content: () => content,
    ...(analysis === undefined || stems === undefined ? {} : { analysis, stems }),
    ...(pluginServices === undefined ? {} : { plugins: pluginServices }),
    ...(evalTakes === undefined ? {} : { workspaceFiles: evalTakes.reader, takeClips: evalTakes.clips }),
  }).filter((tool) => tool.name !== "style_card" || cardsActive);

  const toolDefinitions = tools.map((tool) => ({
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
  }));

  const project = service.current();

  const context = TurnContextBuilder.project({
    project,
    activeSongId: service.currentSong()?.id ?? null,
    ...(workspaceFiles === undefined || project === null ? {} : { takes: await workspaceFiles.takeSummaries(project.files) }),
    studio: SoundShelves.studio({ content: () => content, ...(pluginServices === undefined ? {} : { plugins: pluginServices }) }, project),
  });

  const systemParts = [
    AGENT_SYSTEM_INSTRUCTIONS,
    ...(cardsActive && forcedCard === null ? [STYLE_CARD_HINT] : []),
    ...(forcedCard === null ? [] : [`<style-card id="${forcedCard.id}" name="${forcedCard.name}">\n${forcedCard.body}\n</style-card>`]),
    `<nodaw-context>\n${context}\n</nodaw-context>`,
  ];

  const messages: Message[] = [
    { role: "system", content: systemParts.join("\n\n") },
    { role: "user", content: scenario.prompt },
  ];

  const started = Date.now();
  let modelCalls = 0;
  let toolCalls = 0;
  let toolErrors = 0;
  let outputChars = 0;
  let imageBytes = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let mutations = 0;
  let nudges = 0;
  const cardsLoaded: string[] = forcedCard === null ? [] : [forcedCard.id];
  const toolUsage: Record<string, number> = {};

  async function chat(): Promise<Message | null>
  {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(target.endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", ...session, ...(target.token === null ? {} : { authorization: `Bearer ${target.token}` }) },
          body: JSON.stringify({
            model: target.model,
            messages,
            tools: toolDefinitions,
            tool_choice: "auto",
            temperature: 0.2,
            ...(target.reasoning === null ? {} : { reasoning_effort: target.reasoning }),
          }),
        });

        if (!response.ok) {
          throw new Error(`${response.status} ${await response.text()}`);
        }

        const body = await response.json() as {
          choices: Array<{ message: Message; finish_reason?: string }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };

        promptTokens += body.usage?.prompt_tokens ?? 0;
        completionTokens += body.usage?.completion_tokens ?? 0;

        const choice = body.choices[0]!;

        if (choice.finish_reason === "length") {
          process.stdout.write("[eval] the endpoint cut the reply at its own token limit\n");
        }

        return choice.message;
      } catch (error) {
        process.stdout.write(`[eval:${scenario.name}] model error (attempt ${attempt + 1}): ${String(error).slice(0, 200)}\n`);
      }
    }

    return null;
  }

  for (let step = 0; step < maxSteps; step += 1) {
    const reply = await chat();

    modelCalls += 1;

    if (reply === null) {
      break;
    }

    outputChars += reply.content?.length ?? 0;

    if ((reply.content ?? "").trim() !== "") {
      process.stdout.write(`[eval:${scenario.name}] reply ${JSON.stringify(reply.content?.slice(0, 600))}\n`);
    }

    // OpenAI-compatible servers send `tool_calls: null` as often as they omit it.
    const requested = reply.tool_calls ?? [];

    if (requested.length === 0) {
      if (mutations > 0 || nudges >= 2) {
        break;
      }

      nudges += 1;
      messages.push({ role: "user", content: PI_MUTATION_CLAIM_FOLLOW_UP });
      continue;
    }

    messages.push(reply);

    for (const call of requested) {
      const tool = tools.find((entry) => entry.name === call.function.name);
      let args: Record<string, unknown>;

      toolCalls += 1;

      try {
        args = JSON.parse(call.function.arguments) as Record<string, unknown>;
      } catch {
        toolErrors += 1;
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: false, error: "arguments are not JSON" }) });
        continue;
      }

      if (tool === undefined) {
        toolErrors += 1;
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: false, error: "unknown tool" }) });
        continue;
      }

      const result = await tool.handle(args, { contextKey: "eval", isCurrent: () => true });
      const data = result.ok ? result.data as { image?: { dataBase64?: string } } | undefined : undefined;

      process.stdout.write(`[eval:${scenario.name}] tool ${call.function.name} ${result.ok ? "ok" : `error: ${result.error?.slice(0, 160)}`} args=${call.function.arguments.slice(0, 160)}\n`);

      if (!result.ok) {
        toolErrors += 1;
      } else {
        toolUsage[call.function.name] = (toolUsage[call.function.name] ?? 0) + 1;

        if (tool.kind === "mutation") {
          mutations += 1;
        }

        if (call.function.name === "style_card") {
          const loaded = typeof args["id"] === "string" ? args["id"].trim() : "";

          cardsLoaded.push(loaded === "" ? "(list)" : loaded);
        }
      }

      imageBytes += data?.image?.dataBase64?.length ?? 0;
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 1_500) });
    }
  }

  const scoreText = service.activeSong().score;
  const parsed = ScoreParser.parse({ text: scoreText });

  const metrics: ScenarioMetrics = {
    scenario: scenario.name,
    model: target.model,
    cardsLoaded,
    wallMs: Date.now() - started,
    modelCalls,
    toolCalls,
    toolErrors,
    mutations,
    outputChars,
    imageBytes,
    promptTokens,
    completionTokens,
    tracks: parsed.tracks.length,
    clips: parsed.clips.length,
    macros: parsed.macros.length,
    parseErrors: parsed.diagnostics.length,
    toolUsage,
    songs: service.get().songs.map((song) => {
      const summary = SongSummarizer.summarize(song);

      return `${song.id === service.activeSong().id ? "*" : ""}${song.id} ${song.name} (${summary.trackCount} tracks, ${summary.tempo} bpm)`;
    }),
    ...(scenario.group === "quality" ? { qualityCheck: qualityCheck(scenario, parsed.tracks.map((track) => track.sound)) } : {}),
    ...(scenario.expectEffects === undefined ? {} : { effectsCheck: effectsCheck(scenario, scoreText.split("\n").filter((line) => EFFECT_LINE.test(line))) }),
    score: scoreText,
  };

  process.stdout.write(`[eval] ${JSON.stringify({ ...metrics, score: undefined })}\n`);

  return metrics;
}

function scenarioPlugins(scenario: Scenario): typeof plugins
{
  return scenario.group === "quality" ? qualityPlugins : plugins;
}

function qualityCheck(scenario: Scenario, sounds: readonly string[]): NonNullable<ScenarioMetrics["qualityCheck"]>
{
  const chosen = sounds.filter((sound) => sound !== "");
  const missing = (scenario.expectSounds ?? []).filter((pattern) => !chosen.some((sound) => new RegExp(pattern, "u").test(sound)));
  const forbidden = chosen.filter((sound) => (scenario.forbidSounds ?? []).some((pattern) => new RegExp(pattern, "u").test(sound)));

  return { sounds: chosen, missing, forbidden, passed: missing.length === 0 && forbidden.length === 0 };
}

function effectsCheck(scenario: Scenario, lines: readonly string[]): NonNullable<ScenarioMetrics["effectsCheck"]>
{
  const missing = (scenario.expectEffects ?? []).filter((pattern) => !lines.some((line) => new RegExp(pattern, "u").test(line)));

  return { lines, missing, passed: missing.length === 0 };
}

function scenarioChains(scenarios: readonly Scenario[]): Scenario[][]
{
  const chains: Scenario[][] = [];

  for (const scenario of scenarios) {
    const current = chains[chains.length - 1];

    if (current === undefined || scenario.fresh === true) {
      chains.push([scenario]);
      continue;
    }

    current.push(scenario);
  }

  return chains;
}

async function runChains(chains: readonly Scenario[][], width: number, run: (chain: readonly Scenario[]) => Promise<void>): Promise<void>
{
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < chains.length) {
      const chain = chains[next]!;

      next += 1;
      await run(chain);
    }
  };

  await Promise.all(Array.from({ length: Math.max(1, Math.min(width, chains.length)) }, worker));
}

function writeResults(results: readonly ScenarioMetrics[]): void
{
  const output = process.env["NODAW_EVAL_OUT"] ?? fileURLToPath(new URL("../../target/eval-results.json", import.meta.url));

  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(results, null, 2));
  process.stdout.write(`[eval] wrote ${output} (${results.length} scenarios)\n`);
}

function saveScore(service: ProjectFileService, name: string): void
{
  const score = service.activeSong().score;

  if (scoresDirectory === null || score.trim() === "") {
    return;
  }

  const sounds = service.assets.soundTexts();

  mkdirSync(scoresDirectory, { recursive: true });
  writeFileSync(join(scoresDirectory, `${name}.nds`), score);

  if (sounds.size > 0) {
    writeFileSync(join(scoresDirectory, `${name}.sounds.json`), JSON.stringify(Object.fromEntries(sounds), null, 2));
  }
}

describe.skipIf(!enabled)("eval v2", () => {
  it("runs the scenario sequence with full cost accounting", async () => {
    const selected = SCENARIOS.filter((entry) => filter === null || filter.includes(entry.name) || filter.includes(entry.group)).filter((entry) => entry.group !== "plugins" || plugins !== undefined);
    const results: ScenarioMetrics[] = [];
    const soundCounts = new Map<string, number>();

    const runChain = async (chain: readonly Scenario[]): Promise<void> => {
      const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

      service.setContentProvider(() => content);

      const chainPlugins = chain[0] === undefined ? undefined : scenarioPlugins(chain[0]);

      if (chainPlugins !== undefined) {
        service.setPluginProvider(() => chainPlugins.catalog.installed());
      }

      service.createProject(`Eval ${chain[0]?.name ?? "v2"}`);

      const evalTakes = chain[0]?.takes === true ? EvalTakes.add(service) : undefined;

      for (const scenario of chain) {
        try {
          results[selected.indexOf(scenario)] = await runScenario(service, scenario, evalTakes);
        } finally {
          saveScore(service, scenario.name);
        }

        if (scenario.name === "sfx-batch") {
          const sounds = service.assets.soundTexts();

          soundCounts.set(scenario.name, sounds.size);
          process.stdout.write(`[eval] sfx-batch sounds: ${[...sounds.keys()].join(", ")}\n`);
        }
      }
    };

    try {
      await runChains(scenarioChains(selected), parallelChains, runChain);
    } finally {
      writeResults(results.filter((metrics) => metrics !== undefined));
    }

    for (const [index, scenario] of selected.entries()) {
      const metrics = results[index]!;

      if (scenario.name !== "sfx-batch" || metrics.score.trim() !== "") {
        expect(metrics.parseErrors, scenario.name).toBe(0);
      }

      if (scenario.name === "sfx-batch") {
        expect(soundCounts.get(scenario.name) ?? 0, scenario.name).toBeGreaterThanOrEqual(3);
        expect(metrics.mutations, scenario.name).toBeGreaterThan(0);
        expect(metrics.toolUsage["make_sfx"] ?? 0, scenario.name).toBeGreaterThan(0);
      } else {
        expect(metrics.tracks, scenario.name).toBeGreaterThan(0);
        expect(metrics.clips, scenario.name).toBeGreaterThan(0);
      }

      if (scenario.name === "takes-keep-vocal") {
        const vocal = EvalTakes.keptVocal(metrics.score);

        expect(vocal.problems, scenario.name).toEqual([]);
      }

      if (scenario.name === "takes-whole-vocal") {
        expect(EvalTakes.wholeVocal(metrics.score).problems, scenario.name).toEqual([]);
      }

      if (scenario.name === "takes-vocal-energy") {
        const follow = await EvalTakes.vocalFollow(metrics.score, stems);

        process.stdout.write(`[eval] takes-vocal-energy measured backing: ${follow.sections.join(" | ")}\n`);
        expect(follow.problems, scenario.name).toEqual([]);
      }
    }
    // No time limit: 2_147_483_647 ms is setTimeout's maximum delay (about 24 days).
  }, 2_147_483_647);
});
