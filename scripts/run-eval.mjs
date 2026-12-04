#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const harness = "tests/Support/AgentEval.test.ts";
const defaultSummary = "target/eval-summary.md";
const defaultResults = "target/eval-results.json";

const METRICS = [
  ["modelCalls", "Model calls"],
  ["toolCalls", "Tool calls"],
  ["toolErrors", "Tool errors"],
  ["mutations", "Mutations"],
  ["promptTokens", "Prompt tokens"],
  ["completionTokens", "Completion tokens"],
  ["imageBytes", "Image bytes"],
  ["wallMs", "Wall ms"],
  ["tracks", "Tracks"],
  ["clips", "Clips"],
  ["macros", "Macros"],
  ["parseErrors", "Parse errors"],
];

function usage()
{
  return [
    "Usage: pnpm eval [--cards] [--compare] [--repeat <n>] [--out <path>] [--dry-run]",
    "",
    "  --cards        Keep the style_card tool in the toolset; the model loads a card itself.",
    "  --compare      Run without and with the style_card tool, then diff the metric medians",
    "                 (3 runs per arm by default; the summary shows per-run rows and the spread).",
    "  --repeat <n>   Runs per arm (default 1; --compare defaults to 3).",
    `  --out <path>   Markdown summary path (default ${defaultSummary}).`,
    "  --dry-run      Print the harness commands without running the model.",
    "  -h, --help     Show this help.",
    "",
    `Results JSON: NODAW_EVAL_OUT (default ${defaultResults}); each run writes <base>.run<i>.json.`,
  ].join("\n");
}

function parseArguments(argv)
{
  const options = { cards: false, compare: false, dryRun: false, help: false, out: null, repeat: null };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "--cards") {
      options.cards = true;
      continue;
    }

    if (argument === "--compare") {
      options.compare = true;
      continue;
    }

    if (argument === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (argument === "--help" || argument === "-h") {
      options.help = true;
      continue;
    }

    if (argument === "--out" || argument === "--repeat") {
      const value = argv[index + 1];

      if (value === undefined || value.startsWith("--")) {
        throw new Error(`${argument} needs a value`);
      }

      if (argument === "--out") {
        options.out = value;
      } else {
        const repeat = Number.parseInt(value, 10);

        if (!Number.isInteger(repeat) || repeat < 1 || String(repeat) !== value) {
          throw new Error("--repeat needs a positive integer");
        }

        options.repeat = repeat;
      }

      index += 1;
      continue;
    }

    throw new Error(`unknown argument: ${argument}`);
  }

  return options;
}

function resultsPathFor(base, mode)
{
  const extension = path.extname(base);
  const stem = extension === "" ? base : base.slice(0, -extension.length);

  return `${stem}.${mode}${extension === "" ? ".json" : extension}`;
}

function runPathFor(base, index)
{
  const extension = path.extname(base);
  const stem = extension === "" ? base : base.slice(0, -extension.length);

  return `${stem}.run${index}${extension === "" ? ".json" : extension}`;
}

function runHarness(cards, resultsPath)
{
  const env = {
    ...process.env,
    NODAW_EVAL: "1",
    NODAW_EVAL_CARDS: cards ? "1" : "0",
    NODAW_EVAL_OUT: resultsPath,
  };
  const result = spawnSync("pnpm", ["exec", "vitest", "run", harness], { cwd: root, env, stdio: "inherit" });

  if (result.error !== undefined) {
    process.stderr.write(`[eval] failed to start pnpm: ${result.error.message}\n`);

    return 1;
  }

  return result.status ?? 1;
}

function readResults(resultsPath)
{
  if (!fs.existsSync(resultsPath)) {
    return null;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(resultsPath, "utf8"));

    return Array.isArray(parsed) ? parsed : null;
  } catch (error) {
    process.stderr.write(`[eval] cannot parse ${resultsPath}: ${error.message}\n`);

    return null;
  }
}

function formatNumber(value)
{
  return typeof value === "number" && Number.isFinite(value) ? String(Math.round(value)) : "–";
}

function formatDelta(before, after)
{
  if (before === null || after === null || !Number.isFinite(before) || !Number.isFinite(after)) {
    return "–";
  }

  const delta = Math.round(after - before);

  return delta > 0 ? `+${delta}` : String(delta);
}

function formatCards(cards)
{
  return Array.isArray(cards) && cards.length > 0 ? cards.join(", ") : "–";
}

function table(header, rows)
{
  return [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");
}

function numbersFor(results, key)
{
  return results.map((result) => result[key]).filter((value) => typeof value === "number" && Number.isFinite(value));
}

function median(values)
{
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function formatRange(values)
{
  const center = median(values);

  if (center === null) {
    return "–";
  }

  const minimum = Math.min(...values);
  const maximum = Math.max(...values);

  return minimum === maximum ? formatNumber(center) : `${formatNumber(minimum)}…${formatNumber(maximum)}`;
}

function armResults(arm)
{
  return arm.runs.flatMap((run) => run.results ?? []);
}

function scenarioResults(results, scenario)
{
  return results.filter((result) => result.scenario === scenario);
}

function scenarioNames(results)
{
  return [...new Set(results.map((result) => result.scenario))];
}

function metricTable(arms)
{
  const showMode = arms.length > 1;
  const header = ["Scenario", ...(showMode ? ["Mode"] : []), "Run", "Cards loaded", ...METRICS.map(([, label]) => label)];
  const rows = [];

  for (const arm of arms) {
    for (const run of arm.runs) {
      for (const result of run.results ?? []) {
        rows.push([
          result.scenario ?? "?",
          ...(showMode ? [arm.label] : []),
          String(run.index),
          formatCards(result.cardsLoaded),
          ...METRICS.map(([key]) => formatNumber(result[key])),
        ]);
      }
    }
  }

  return table(header, rows);
}

function spreadTable(arms)
{
  const showMode = arms.length > 1;
  const header = ["Scenario", ...(showMode ? ["Mode"] : []), "Cards loaded", ...METRICS.map(([, label]) => label)];
  const rows = [];

  for (const arm of arms) {
    const results = armResults(arm);

    for (const scenario of scenarioNames(results)) {
      const scenarioRuns = scenarioResults(results, scenario);

      rows.push([
        scenario,
        ...(showMode ? [arm.label] : []),
        formatCards([...new Set(scenarioRuns.flatMap((result) => result.cardsLoaded ?? []))]),
        ...METRICS.map(([key]) => formatRange(numbersFor(scenarioRuns, key))),
      ]);
    }
  }

  return table(header, rows);
}

function deltaTable(withoutArm, withArm)
{
  const rows = [];
  const withoutResults = armResults(withoutArm);
  const withResults = armResults(withArm);

  for (const [key, label] of METRICS) {
    for (const scenario of scenarioNames(withoutResults)) {
      const before = median(numbersFor(scenarioResults(withoutResults, scenario), key));
      const after = median(numbersFor(scenarioResults(withResults, scenario), key));

      if (before === null || after === null) {
        continue;
      }

      rows.push([label, scenario, formatNumber(before), formatNumber(after), formatDelta(before, after)]);
    }
  }

  return table(["Metric", "Scenario", "Without cards (median)", "With cards (median)", "Δ"], rows);
}

function summaryMarkdown(options, arms, repeat)
{
  const cardsLine = options.compare ? "compare (without vs with the style_card tool)" : options.cards ? "style_card tool available" : "style_card tool removed";
  const lines = [
    "# NoDAW agent eval summary",
    "",
    `- Generated: ${new Date().toISOString()}`,
    `- Model: \`${process.env.NODAW_EVAL_MODEL ?? "ornith"}\``,
    `- Endpoint: \`${process.env.NODAW_EVAL_ENDPOINT ?? "http://localhost:8000/v1/chat/completions"}\``,
    `- Steps: ${process.env.NODAW_EVAL_STEPS ?? "16"}`,
    `- Scenarios: ${process.env.NODAW_EVAL_SCENARIOS ?? "all"}`,
    `- Cards: ${cardsLine}`,
    `- Repeats per arm: ${repeat}`,
    "",
    "## Per-run metrics",
    "",
    metricTable(arms),
    "",
    "## Spread per arm (min…max)",
    "",
    spreadTable(arms),
  ];

  for (const arm of arms) {
    for (const run of arm.runs) {
      if (run.results === null) {
        lines.push("", `> ${arm.label} run ${run.index}: no results (harness exit ${run.status}); see the run log above.`);
      } else if (run.results.length === 0) {
        lines.push("", `> ${arm.label} run ${run.index}: no scenarios matched the filter.`);
      } else if (run.status !== 0) {
        lines.push("", `> ${arm.label} run ${run.index}: harness assertions failed (exit ${run.status}); the metrics above are partial.`);
      }
    }
  }

  if (options.compare) {
    const without = arms[0];
    const withCards = arms[1];
    const withoutResults = without === undefined ? [] : armResults(without);
    const withResults = withCards === undefined ? [] : armResults(withCards);

    lines.push("", "## Style-card delta (with − without, medians)", "");
    lines.push(withoutResults.length > 0 && withResults.length > 0 ? deltaTable(without, withCards) : "_Delta needs both arms to produce results._");
  }

  return `${lines.join("\n")}\n`;
}

function main()
{
  let options;

  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`[eval] ${error.message}\n\n${usage()}\n`);
    process.exitCode = 2;

    return;
  }

  if (options.help) {
    process.stdout.write(`${usage()}\n`);

    return;
  }

  const repeat = options.repeat ?? (options.compare ? 3 : 1);
  const summaryPath = options.out ?? path.resolve(root, defaultSummary);
  const baseResults = process.env.NODAW_EVAL_OUT ?? path.resolve(root, defaultResults);
  const plans = options.compare
    ? [
      { label: "without cards", cards: false, resultsBase: resultsPathFor(baseResults, "without-cards") },
      { label: "with cards", cards: true, resultsBase: resultsPathFor(baseResults, "with-cards") },
    ]
    : [
      { label: options.cards ? "cards" : "no cards", cards: options.cards, resultsBase: baseResults },
    ];

  if (options.dryRun) {
    for (const plan of plans) {
      for (let index = 1; index <= repeat; index += 1) {
        process.stdout.write(`[dry-run] NODAW_EVAL=1 NODAW_EVAL_CARDS=${plan.cards ? "1" : "0"} NODAW_EVAL_OUT=${runPathFor(plan.resultsBase, index)} pnpm exec vitest run ${harness}\n`);
      }
    }

    process.stdout.write(`[dry-run] ${plans.length} arm(s) × ${repeat} run(s); summary would be written to ${summaryPath}\n`);

    return;
  }

  const arms = plans.map((plan) => {
    const runs = [];

    for (let index = 1; index <= repeat; index += 1) {
      const resultsPath = runPathFor(plan.resultsBase, index);

      fs.mkdirSync(path.dirname(resultsPath), { recursive: true });
      fs.rmSync(resultsPath, { force: true });

      process.stdout.write(`[eval] ${plan.label} run ${index}/${repeat}: pnpm exec vitest run ${harness}\n`);

      const status = runHarness(plan.cards, resultsPath);

      runs.push({ index, status, results: readResults(resultsPath) });
    }

    return { ...plan, runs };
  });

  const markdown = summaryMarkdown(options, arms, repeat);

  fs.mkdirSync(path.dirname(summaryPath), { recursive: true });
  fs.writeFileSync(summaryPath, markdown);
  process.stdout.write(markdown);
  process.stdout.write(`\n[eval] summary written to ${summaryPath}\n`);

  const incomplete = arms.some((arm) => arm.runs.some((run) => run.status !== 0 || run.results === null));

  if (incomplete) {
    process.exitCode = 1;
  }
}

main();
