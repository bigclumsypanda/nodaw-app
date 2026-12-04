#!/usr/bin/env node

const url = process.env.NODAW_MCP_URL ?? "http://127.0.0.1:7440/mcp";
const [command, tool, rawArgs] = process.argv.slice(2);

let nextId = 1;

async function rpc(method, params)
{
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const text = await response.text();
  const json = text.startsWith("{") ? text : text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5)).join("");

  if (!response.ok) {
    throw new Error(`${response.status} ${text}`);
  }

  const message = JSON.parse(json);

  if (message.error) {
    throw new Error(JSON.stringify(message.error));
  }

  return message.result;
}

function printResult(result)
{
  for (const item of result.content ?? []) {
    if (item.type === "text") {
      console.log(item.text);
    } else {
      console.log(`[${item.type}${item.mimeType ? ` ${item.mimeType}` : ""}, ${item.data?.length ?? 0} base64 chars]`);
    }
  }

  if (result.isError) {
    process.exitCode = 1;
  }
}

try {
  if (command === "tools") {
    const result = await rpc("tools/list", {});

    for (const entry of result.tools) {
      console.log(`${entry.name}: ${(entry.description ?? "").split("\n")[0]}`);
    }
  } else if (command === "schema" && tool) {
    const result = await rpc("tools/list", {});

    console.log(JSON.stringify(result.tools.find((entry) => entry.name === tool)?.inputSchema ?? null, null, 2));
  } else if (command === "call" && tool) {
    printResult(await rpc("tools/call", { name: tool, arguments: rawArgs ? JSON.parse(rawArgs) : {} }));
  } else if (command === "context") {
    printResult(await rpc("tools/call", { name: "get_project_context", arguments: {} }));
  } else {
    console.error("usage: nodaw-mcp tools | schema <tool> | call <tool> ['<json args>'] | context");
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`nodaw-mcp: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
