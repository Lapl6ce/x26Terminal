// Usage: npm run manifest [-- https://your-domain/mcp]
// Regenerates voiceos/voiceos.integration.json from src/toolDefs.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildManifest } from "./toolDefs.js";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "voiceos", "voiceos.integration.json");
const url = process.argv[2] ?? process.env.MCP_PUBLIC_URL ?? "https://178-156-255-42.sslip.io/mcp";
if (!/^https:\/\//.test(url)) throw new Error("manifest URL must be https://");
fs.writeFileSync(out, JSON.stringify(buildManifest(url), null, 2) + "\n");
console.log(`wrote ${out} (url=${url})`);
