import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { AiError } from "./ai.js";
import { CITY_IDS, SCENE_IDS } from "./content.js";
import { GameError, MAX_UTTERANCE_CHARS, type Game } from "./state.js";
import { TOOL_TEXT } from "./toolDefs.js";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

async function run(fn: () => Promise<string>): Promise<ToolResult> {
  try {
    return ok(await fn());
  } catch (e) {
    if (e instanceof GameError) return fail(`Error: ${e.message}`);
    if (e instanceof AiError) {
      console.error(`[ai] ${e.message}`);
      return fail("Error: the character could not reply right now. Nothing changed; please try again.");
    }
    console.error("[mcp] unexpected error", e);
    return fail("Error: internal server error. Nothing changed.");
  }
}

/** A fresh MCP server per request (stateless Streamable HTTP); the Game is shared. */
export function buildMcpServer(game: Game): McpServer {
  const server = new McpServer({ name: "cityquest", version: "0.3.0" });

  server.registerTool(
    "start_scene",
    {
      title: TOOL_TEXT.start_scene.title,
      description: TOOL_TEXT.start_scene.description,
      inputSchema: {
        scene: z.enum(SCENE_IDS).describe(TOOL_TEXT.start_scene.sceneArg),
        city: z.enum(CITY_IDS).optional().describe(TOOL_TEXT.start_scene.cityArg),
      },
    },
    ({ scene, city }) => run(() => game.startScene(scene, city)),
  );

  server.registerTool(
    "respond",
    {
      title: TOOL_TEXT.respond.title,
      description: TOOL_TEXT.respond.description,
      inputSchema: {
        utterance: z.string().min(1).max(MAX_UTTERANCE_CHARS).describe(TOOL_TEXT.respond.utteranceArg),
      },
    },
    ({ utterance }) => run(() => game.respond(utterance)),
  );

  server.registerTool(
    "get_help",
    {
      title: TOOL_TEXT.get_help.title,
      description: TOOL_TEXT.get_help.description,
      inputSchema: { type: z.enum(["hint", "repeat", "slower"]).describe(TOOL_TEXT.get_help.typeArg) },
    },
    ({ type }) => run(() => game.help(type)),
  );

  return server;
}
