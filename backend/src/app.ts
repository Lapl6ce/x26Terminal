import crypto from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Config } from "./config.js";
import type { LoadedContent } from "./content.js";
import { buildMcpServer } from "./mcp.js";
import type { Game } from "./state.js";

const BODY_LIMIT = "16kb";
const REQUEST_TIMEOUT_MS = 30_000;

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function bearer(req: Request): string | undefined {
  const h = req.get("authorization");
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : undefined;
}

export function createApp(cfg: Config, game: Game, loaded: LoadedContent) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");

  // DNS rebinding protection: only accept known Host headers.
  app.use((req, res, next) => {
    const host = (req.hostname ?? "").toLowerCase();
    if (!cfg.allowedHosts.includes(host)) return res.status(421).json({ error: "host not allowed" });
    next();
  });

  app.use((req, res, next) => {
    res.setTimeout(REQUEST_TIMEOUT_MS, () => {
      if (!res.headersSent) res.status(503).json({ error: "request timed out" });
    });
    res.set("cache-control", "no-store");
    next();
  });

  // ---- GET /state: public, CORS for the configured frontend origin only ----
  const stateCors = cors({
    origin: (origin, cb) => cb(null, !!origin && !!cfg.frontendOrigin && origin === cfg.frontendOrigin),
    methods: ["GET"],
  });
  app.options("/state", stateCors);
  app.get("/state", stateCors, (_req, res) => {
    res.json(game.snapshot());
  });

  app.get("/health", (_req, res) => {
    res.json({ ok: true, content: loaded.source, aiMode: cfg.ai.mode });
  });

  // ---- POST /reset: admin token, no CORS ----
  app.post("/reset", (req, res) => {
    if (!cfg.adminToken) return res.status(503).json({ error: "reset disabled: ADMIN_TOKEN not configured" });
    const token = bearer(req);
    if (!token || !safeEqual(token, cfg.adminToken)) return res.status(401).json({ error: "unauthorized" });
    void game.reset().then((s) => res.json(s));
  });

  // ---- /mcp: stateless Streamable HTTP ----
  const mcpAuth = (req: Request, res: Response, next: NextFunction) => {
    if (!cfg.mcpToken) return next();
    const token = bearer(req);
    if (!token || !safeEqual(token, cfg.mcpToken)) {
      return res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "unauthorized" }, id: null });
    }
    next();
  };

  app.post("/mcp", mcpAuth, express.json({ limit: BODY_LIMIT }), async (req, res) => {
    const server = buildMcpServer(game);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error("[mcp] request failed", e);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
      }
    }
  });
  const methodNotAllowed = (_req: Request, res: Response) =>
    res.status(405).set("allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);

  app.use((_req, res) => res.status(404).json({ error: "not found" }));

  // Body-parser errors (too large, bad JSON) and anything else.
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = typeof err?.status === "number" ? err.status : 500;
    if (status === 413) return res.status(413).json({ jsonrpc: "2.0", error: { code: -32600, message: "Request too large" }, id: null });
    if (status === 400) return res.status(400).json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null });
    console.error("[http] error", err);
    res.status(500).json({ error: "internal server error" });
  });

  return app;
}
