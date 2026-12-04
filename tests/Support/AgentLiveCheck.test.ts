import { describe, expect, it } from "vitest";

import { AGENT_SYSTEM_INSTRUCTIONS } from "@/Application/Agents/Config/AgentInstructions";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const live = process.env["NODAW_LIVE"] === "1";
const endpoint = process.env["NODAW_LIVE_ENDPOINT"] ?? "http://localhost:8000/v1/chat/completions";
const model = process.env["NODAW_LIVE_MODEL"] ?? "ornith";
const maxSteps = Number.parseInt(process.env["NODAW_LIVE_STEPS"] ?? "16", 10);

interface Message
{
  readonly role: string;
  readonly content?: string | null;
  readonly tool_calls?: ReadonlyArray<{ readonly id: string; readonly function: { readonly name: string; readonly arguments: string } }>;
  readonly tool_call_id?: string;
}

describe.skipIf(!live)("live toolset check", () => {
  it("composes from a fresh project, edits the second A and adds a variant", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Live check");

    const tools = AgentToolSetFactory.create({ projectFiles: service });

    const toolDefinitions = tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
    }));

    async function chat(messages: readonly Message[]): Promise<Message>
    {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, messages, tools: toolDefinitions, tool_choice: "auto", temperature: 0.2, max_tokens: 4_096 }),
      });

      if (!response.ok) {
        throw new Error(`model request failed: ${response.status} ${await response.text()}`);
      }

      const body = await response.json() as { choices: Array<{ message: Message }> };

      return body.choices[0]!.message;
    }

    async function run(prompt: string): Promise<string[]>
    {
      const context = "Project: Live check\nCall get_song for the score outline and its revision before editing.";

      const messages: Message[] = [
        { role: "system", content: `${AGENT_SYSTEM_INSTRUCTIONS}\n\n<nodaw-context>\n${context}\n</nodaw-context>` },
        { role: "user", content: prompt },
      ];

      const warnings: string[] = [];
      let mutations = 0;
      let nudges = 0;

      process.stdout.write(`\n=== prompt: ${prompt}\n`);

      for (let step = 0; step < maxSteps; step += 1) {
        let reply: Message | null = null;

        for (let attempt = 0; attempt < 3 && reply === null; attempt += 1) {
          try {
            reply = await chat(messages);
          } catch (error) {
            process.stdout.write(`model error (attempt ${attempt + 1}): ${String(error).slice(0, 300)}\n`);
          }
        }

        if (reply === null) {
          break;
        }

        if (reply.tool_calls === undefined || reply.tool_calls.length === 0) {
          process.stdout.write(`model: ${(reply.content ?? "").slice(0, 400)}\n`);

          if (mutations > 0 || nudges >= 2) {
            break;
          }

          nudges += 1;
          messages.push({ role: "user", content: "Please continue and write the song now with the tools (set_song and write_tracks)." });
          continue;
        }

        messages.push(reply);

        for (const call of reply.tool_calls) {
          const tool = tools.find((entry) => entry.name === call.function.name);
          let args: Record<string, unknown>;

          try {
            args = JSON.parse(call.function.arguments) as Record<string, unknown>;
          } catch {
            messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: false, error: "arguments are not JSON" }) });
            continue;
          }

          if (tool === undefined) {
            messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: false, error: `unknown tool ${call.function.name}` }) });
            continue;
          }

          process.stdout.write(`    args ${call.function.name}: ${call.function.arguments.slice(0, 400)}\n`);

          const result = await tool.handle(args, { contextKey: "live", isCurrent: () => true });
          const data = result.ok ? result.data as { warnings?: string[] } | undefined : undefined;

          if (data?.warnings !== undefined) {
            warnings.push(...data.warnings);
          }

          if (result.ok && tool.kind === "mutation") {
            mutations += 1;
          }

          const outcome = result.ok ? (result.summary ?? "ok").slice(0, 160) : `ERROR ${result.error.slice(0, 220)}`;

          process.stdout.write(`  tool ${call.function.name}: ${outcome}\n`);
          messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 1_500) });
        }
      }

      return warnings;
    }

    const firstWarnings = await run("Make a short 8-bar calm loop in A minor at 80 bpm. Use two or three tracks and declare 2-4 macros on each.");

    process.stdout.write(`\n--- score after prompt 1:\n${service.activeSong().score}\n`);

    expect(service.activeSong().score).toContain("track ");
    expect(service.activeSong().score).toContain("macro ");
    expect(service.activeSong().score).toContain("song ");

    await run(
      "Add a lead track playing a line over A. Change the form to two occurrences (A:8 A:8). Then edit only the second A occurrence of the lead line, and add a calm variant of A as a third occurrence.",
    );

    process.stdout.write(`\n--- score after prompt 2:\n${service.activeSong().score}\n`);
    process.stdout.write(`warnings from prompt 1: ${firstWarnings.length === 0 ? "(none)" : firstWarnings.join(" | ")}\n`);

    expect(service.activeSong().score).toContain("A#2");
    expect(service.activeSong().score).toContain("/calm");
  }, 900_000);
});
