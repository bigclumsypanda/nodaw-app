#!/usr/bin/env node

import { writeFileSync } from "node:fs";

const [command, ...rest] = process.argv.slice(2);
const timeoutMs = Number(process.env.TAURI_BRIDGE_TIMEOUT_MS ?? 120_000);

function connect(port)
{
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);

    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener("error", () => reject(new Error(`no bridge on port ${port}`)), { once: true });
  });
}

async function open()
{
  const ports = process.env.TAURI_BRIDGE_PORT ? [Number(process.env.TAURI_BRIDGE_PORT)] : Array.from({ length: 10 }, (_, index) => 9223 + index);

  for (const port of ports) {
    try {
      return await connect(port);
    } catch {
    }
  }

  throw new Error("the bridge is not reachable: is the debug app (pnpm dev) running?");
}

function send(socket, name, args)
{
  const id = `cli-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${name} timed out`)), timeoutMs);

    socket.addEventListener("message", function onMessage(event) {
      const message = JSON.parse(String(event.data));

      if (message.id !== id) {
        return;
      }

      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);

      if (message.success) {
        resolve(message.data);
      } else {
        reject(new Error(message.error ?? "the bridge refused the request"));
      }
    });
    socket.send(JSON.stringify({ id, command: name, args }));
  });
}

function print(value)
{
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
}

const socket = await open().catch((error) => {
  console.error(`tauri-bridge: ${error.message}`);
  process.exit(1);
});

try {
  if (command === "windows") {
    print(await send(socket, "list_windows", {}));
  } else if (command === "js" && rest[0]) {
    print(await send(socket, "execute_js", { script: rest[0], windowLabel: "main" }));
  } else if (command === "invoke" && rest[0]) {
    const script = `return await window.__TAURI__.core.invoke(${JSON.stringify(rest[0])}, ${rest[1] ?? "{}"});`;

    print(await send(socket, "execute_js", { script: `(async () => { ${script} })()`, windowLabel: "main" }));
  } else if (command === "shot" && rest[0]) {
    const data = await send(socket, "capture_native_screenshot", { format: "png", maxWidth: rest[1] ? Number(rest[1]) : undefined, windowLabel: "main" });

    writeFileSync(rest[0], Buffer.from(data.dataUrl.replace(/^data:image\/\w+;base64,/, ""), "base64"));
    print(`${rest[0]} ${data.imageWidth}x${data.imageHeight}`);
  } else if (command === "logs") {
    const count = Number(rest[0] ?? 50);

    print(await send(socket, "execute_js", { script: `return (window.__MCP_CONSOLE_LOGS__ ?? []).slice(-${count});`, windowLabel: "main" }));
  } else if (command === "text") {
    print(await send(socket, "execute_js", { script: "return document.body.innerText;", windowLabel: "main" }));
  } else {
    console.error("usage: tauri-bridge windows | js '<script>' | invoke <command> ['<json>'] | shot <out.png> [maxWidth] | logs [n] | text");
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`tauri-bridge: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  socket.close();
}
