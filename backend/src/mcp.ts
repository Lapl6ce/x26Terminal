import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { AiError } from "./ai.js";
import { SCENE_IDS } from "./content.js";
import { GameError, MAX_UTTERANCE_CHARS, type Game } from "./state.js";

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
  const server = new McpServer({ name: "cityquest", version: "0.1.0" });

  server.registerTool(
    "start_scene",
    {
      title: "Start a CityQuest scene",
      description:
        "Start (or restart) a Tokyo practice scene. Use when the player picks a place to visit: station (Train Station), restaurant (Restaurant) or market (Street Market). Returns the character's opening line in Japanese; read it to the player.",
      inputSchema: { scene: z.enum(SCENE_IDS).describe("Scene ID: station, restaurant or market") },
    },
    ({ scene }) => run(() => game.startScene(scene)),
  );

  server.registerTool(
    "respond",
    {
      title: "Say something to the character",
      description:
        "Send what the player just said to the character in the active scene and get the character's reply. " +
        "IMPORTANT: pass the player's EXACT words as transcribed, including Japanese, romaji, English or mixed speech and any mistakes. " +
        "Do not translate, correct, summarise, complete or rewrite them. Fails if no scene is active.",
      inputSchema: {
        utterance: z
          .string()
          .min(1)
          .max(MAX_UTTERANCE_CHARS)
          .describe("The player's exact words, verbatim. No translation or rewriting."),
      },
    },
    ({ utterance }) => run(() => game.respond(utterance)),
  );

  server.registerTool(
    "get_help",
    {
      title: "Get help in the current scene",
      description:
        "Help for the active scene. type=hint returns a text hint shown on screen. type=repeat replays the character's last line. type=slower replays it slowly. Fails if no scene is active.",
      inputSchema: { type: z.enum(["hint", "repeat", "slower"]).describe("hint, repeat or slower") },
    },
    ({ type }) => run(() => game.help(type)),
  );

  return server;
}
