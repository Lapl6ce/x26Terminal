import { generateReply } from "./ai.js";
import { createApp } from "./app.js";
import { describeConfig, loadConfig } from "./config.js";
import { ContentError, loadContent } from "./content.js";
import { Game } from "./state.js";

function main() {
  const cfg = loadConfig();
  let loaded;
  try {
    loaded = loadContent(cfg.contentPath);
  } catch (e) {
    if (e instanceof ContentError) {
      console.error(`\n[content] INVALID CONTENT - server not started.\n${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }

  console.log("[config]", describeConfig(cfg));
  console.log(`[content] source=${loaded.source}${loaded.source === "placeholder" ? "  *** USING PLACEHOLDER CONTENT ***" : ""}`);
  for (const w of loaded.warnings) console.log(`[content] note: ${w}`);
  if (!cfg.mcpToken) console.warn("[security] WARNING: /mcp is UNPROTECTED (MCP_TOKEN not set). Anyone who can reach it can drive the game.");
  if (cfg.host !== "127.0.0.1" && cfg.host !== "localhost") console.warn(`[security] WARNING: binding to ${cfg.host}, not 127.0.0.1`);

  const game = new Game(loaded.content, (input) => generateReply(cfg.ai, input));
  const app = createApp(cfg, game, loaded);
  const server = app.listen(cfg.port, cfg.host, () => {
    console.log(`[http] CityQuest backend listening on http://${cfg.host}:${cfg.port}`);
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;

  const stop = () => server.close(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main();
