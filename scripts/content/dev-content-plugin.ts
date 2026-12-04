import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import type { Plugin } from "vite";

import { desktopContentRoot } from "./content-root.mjs";

const PREFIX = "/@nodaw-content";
const PACK_ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;

interface DevPackManifest
{
  readonly name: string;
  readonly version: string;
  readonly license?: unknown;
  readonly files: readonly { readonly path: string; readonly bytes: number }[];
  readonly instruments: readonly Record<string, unknown>[];
}

function readManifest(root: string, id: string): { text: string; manifest: DevPackManifest } | null
{
  try {
    const text = fs.readFileSync(path.join(root, id, "pack.json"), "utf8");
    const manifest = JSON.parse(text) as DevPackManifest;

    return Array.isArray(manifest.files) && Array.isArray(manifest.instruments) ? { text, manifest } : null;
  } catch {
    return null;
  }
}

function packIndex(root: string): unknown[]
{
  if (!fs.existsSync(root)) {
    return [];
  }

  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .flatMap((entry) => {
      const read = readManifest(root, entry.name);

      if (read === null) {
        return [];
      }

      return [{
        id: entry.name,
        name: read.manifest.name,
        version: read.manifest.version,
        hash: crypto.createHash("sha256").update(read.text).digest("hex"),
        license: read.manifest.license ?? null,
        instruments: read.manifest.instruments.map((instrument) => ({ ...instrument, gainDb: instrument["gainDb"] ?? 0 })),
        models: [],
        fileCount: read.manifest.files.length,
        bytesTotal: read.manifest.files.reduce((total, file) => total + file.bytes, 0),
        path: `${PREFIX}/${entry.name}`,
        error: null,
        warnings: [],
      }];
    });
}

function listedFile(root: string, url: string): string | null
{
  let decoded: string;

  try {
    decoded = decodeURIComponent(url);
  } catch {
    return null;
  }

  const [pack, ...rest] = decoded.split("/").filter(Boolean);
  const file = rest.join("/");

  if (pack === undefined || !PACK_ID.test(pack)) {
    return null;
  }

  const read = readManifest(root, pack);
  const resolved = path.resolve(root, pack, file);

  if (read === null || !read.manifest.files.some((entry) => entry.path === file) || !resolved.startsWith(path.join(root, pack) + path.sep)) {
    return null;
  }

  return resolved;
}

export function devContentPlugin(): Plugin
{
  const root = path.resolve(process.env["NODAW_CONTENT_DIR"] ?? desktopContentRoot());

  return {
    name: "nodaw-dev-content",
    apply: "serve",
    configureServer(server)
    {
      server.middlewares.use(PREFIX, (request, response) => {
        const url = (request.url ?? "/").split("?")[0] ?? "/";

        if (url === "/index.json") {
          response.setHeader("Content-Type", "application/json");
          response.end(JSON.stringify(packIndex(root)));

          return;
        }

        const file = listedFile(root, url);

        if (file === null || !fs.existsSync(file)) {
          response.statusCode = 404;
          response.end();

          return;
        }

        response.setHeader("Content-Type", "application/octet-stream");
        response.setHeader("Content-Length", String(fs.statSync(file).size));
        fs.createReadStream(file).pipe(response);
      });
    },
  };
}
