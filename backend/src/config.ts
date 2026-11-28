import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const here = path.dirname(fileURLToPath(import.meta.url));
// backend/src or backend/dist -> repo root
const repoRoot = path.resolve(here, "..", "..");

const csv = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const EnvSchema = z.object({
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  // Exact origin of the Lovable frontend, e.g. https://cityquest.lovable.app
  FRONTEND_ORIGIN: z.string().optional(),
  // Admin token for POST /reset. Never give it to the frontend.
  ADMIN_TOKEN: z.string().optional(),
  // Optional bearer token for /mcp. See README: VoiceOS remote auth is not documented.
  MCP_TOKEN: z.string().optional(),
  // Comma-separated Host header allowlist (DNS rebinding protection).
  ALLOWED_HOSTS: z.string().optional(),
  AI_MODE: z.enum(["mock", "anthropic", "openai"]).default("mock"),
  AI_MODEL: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(25000).default(8000),
  CONTENT_PATH: z.string().optional(),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${msg}`);
  }
  const e = parsed.data;
  const problems: string[] = [];
  if (e.AI_MODE !== "mock") {
    if (!e.AI_MODEL) problems.push(`AI_MODE=${e.AI_MODE} requires AI_MODEL`);
    if (e.AI_MODE === "anthropic" && !e.ANTHROPIC_API_KEY) problems.push("AI_MODE=anthropic requires ANTHROPIC_API_KEY");
    if (e.AI_MODE === "openai" && !e.OPENAI_API_KEY) problems.push("AI_MODE=openai requires OPENAI_API_KEY");
  }
  if (problems.length) throw new Error(`Invalid environment: ${problems.join("; ")}`);

  const allowedHosts = csv(e.ALLOWED_HOSTS);
  return {
    host: e.HOST,
    port: e.PORT,
    // Comma-separated list allowed, e.g. published site + Lovable preview + localhost.
    frontendOrigins: csv(e.FRONTEND_ORIGIN).map((o) => o.replace(/\/$/, "")),
    adminToken: e.ADMIN_TOKEN,
    mcpToken: e.MCP_TOKEN,
    allowedHosts: allowedHosts.length ? allowedHosts : ["localhost", "127.0.0.1"],
    ai: {
      mode: e.AI_MODE,
      model: e.AI_MODEL,
      anthropicKey: e.ANTHROPIC_API_KEY,
      openaiKey: e.OPENAI_API_KEY,
      timeoutMs: e.AI_TIMEOUT_MS,
    },
    contentPath: path.resolve(e.CONTENT_PATH ?? path.join(repoRoot, "content", "content.json")),
  };
}

/** Safe summary for logs: never prints secret values. */
export function describeConfig(c: Config) {
  return {
    listen: `${c.host}:${c.port}`,
    frontendOrigins: c.frontendOrigins.length ? c.frontendOrigins.join(",") : "(not set: /state CORS disabled)",
    adminToken: c.adminToken ? "set" : "NOT SET (POST /reset disabled)",
    mcpAuth: c.mcpToken ? "bearer token required" : "NONE (/mcp is unprotected)",
    allowedHosts: c.allowedHosts.join(","),
    aiMode: c.ai.mode,
    aiModel: c.ai.model ?? "(n/a)",
    aiKey: c.ai.mode === "mock" ? "(n/a)" : "set",
    aiTimeoutMs: c.ai.timeoutMs,
    contentPath: c.contentPath,
  };
}
