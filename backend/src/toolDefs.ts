/**
 * Single source of truth for what the VoiceOS agent is told.
 * Used by the MCP server (src/mcp.ts) AND to generate voiceos/voiceos.integration.json
 * (npm run manifest), so the two can never drift apart.
 *
 * VoiceOS has no system-prompt field; per its docs, tool descriptions are "the agent's
 * routing rule", property descriptions steer argument filling, intents give fast routing
 * for short commands, and asr.vocabulary gives speech-recognition hints.
 */

export const PLAYER_LANGUAGES = "Japanese, romaji, English, Spanish (Mexico) or French, or a mix";

export const TOOL_TEXT = {
  start_scene: {
    title: "Start a CityQuest scene",
    description: [
      "CityQuest is a voice game for rehearsing beginner Japanese for a trip to Tokyo.",
      "Use this tool when the player asks to start, go to, visit, play, restart or switch to a CityQuest place, in any language.",
      "station = train station / estación / gare / 駅. restaurant = restaurant / restaurante / レストラン. market = street market / mercado / marché / 市場.",
      "After it returns, read the returned Japanese line aloud exactly as written, then stop and let the player answer.",
      "Do not translate it, explain it or add commentary.",
    ].join(" "),
    sceneArg:
      "Which place: station, restaurant or market. Map the player's words in any language to one of these three IDs.",
  },
  respond: {
    title: "Say something to the CityQuest character",
    description: [
      "Use this for EVERY line the player says while a CityQuest scene is active, unless they clearly ask for a hint, to repeat, to go slower, or to start or switch scenes.",
      `The player may speak ${PLAYER_LANGUAGES}.`,
      "IMPORTANT: pass the player's EXACT words as transcribed, in the language they used, including mistakes.",
      "Do not translate, correct, summarise, complete, answer for the player or reply as the character yourself.",
      "After it returns, read the returned Japanese line aloud exactly as written, then stop and wait for the player.",
      "If it fails because no scene is active, ask the player which place to visit: station, restaurant or market.",
    ].join(" "),
    utteranceArg: "The player's exact words, verbatim, in whatever language they spoke. Never translated or rewritten.",
  },
  get_help: {
    title: "Get help in the current CityQuest scene",
    description: [
      "Use when the player asks for help during a CityQuest scene, in any language.",
      "type=hint when they ask for a hint, help or what to say (pista, ayuda, indice, aide, ヒント).",
      "type=repeat when they ask to hear the line again (repite, otra vez, répète, encore, もう一度).",
      "type=slower when they ask for it slower (más despacio, plus lentement, ゆっくり).",
      "For repeat or slower, read the returned Japanese line aloud exactly as written.",
      "For hint, tell the player the returned hint briefly.",
    ].join(" "),
    typeArg: "hint, repeat or slower",
  },
} as const;

export const SCENES = ["station", "restaurant", "market"] as const;

type Lang = "en" | "ja" | "es-MX" | "fr";
type Intent = {
  name: string;
  tool: string;
  description: string;
  fixedArgs: Record<string, string>;
  utterances: Record<Lang, string[]>;
  response: Record<Lang, string>;
};

const sceneIntents: Intent[] = [
  {
    name: "start_station",
    tool: "start_scene",
    description: "Start the CityQuest train station scene.",
    fixedArgs: { scene: "station" },
    utterances: {
      en: ["Start the station scene", "Go to the train station", "Take me to the station in CityQuest", "Play the station"],
      ja: ["駅のシーンを始めて", "駅に行きたい", "駅に行く"],
      "es-MX": ["Empieza la escena de la estación", "Vamos a la estación", "Llévame a la estación del tren"],
      fr: ["Commence la scène de la gare", "Va à la gare", "Emmène-moi à la gare"],
    },
    response: { en: "Station", ja: "駅", "es-MX": "Estación", fr: "Gare" },
  },
  {
    name: "start_restaurant",
    tool: "start_scene",
    description: "Start the CityQuest restaurant scene.",
    fixedArgs: { scene: "restaurant" },
    utterances: {
      en: ["Start the restaurant scene", "Go to the restaurant", "Take me to the restaurant in CityQuest", "Play the restaurant"],
      ja: ["レストランのシーンを始めて", "レストランに行きたい", "レストランに行く"],
      "es-MX": ["Empieza la escena del restaurante", "Vamos al restaurante", "Llévame al restaurante"],
      fr: ["Commence la scène du restaurant", "Va au restaurant", "Emmène-moi au restaurant"],
    },
    response: { en: "Restaurant", ja: "レストラン", "es-MX": "Restaurante", fr: "Restaurant" },
  },
  {
    name: "start_market",
    tool: "start_scene",
    description: "Start the CityQuest street market scene.",
    fixedArgs: { scene: "market" },
    utterances: {
      en: ["Start the market scene", "Go to the street market", "Take me to the market in CityQuest", "Play the market"],
      ja: ["市場のシーンを始めて", "市場に行きたい", "市場に行く"],
      "es-MX": ["Empieza la escena del mercado", "Vamos al mercado", "Llévame al mercado"],
      fr: ["Commence la scène du marché", "Va au marché", "Emmène-moi au marché"],
    },
    response: { en: "Market", ja: "市場", "es-MX": "Mercado", fr: "Marché" },
  },
];

const helpIntents: Intent[] = [
  {
    name: "help_hint",
    tool: "get_help",
    description: "Show a hint for the current CityQuest scene.",
    fixedArgs: { type: "hint" },
    utterances: {
      en: ["Give me a hint", "I need a hint", "What should I say?"],
      ja: ["ヒントをください", "ヒント", "何て言えばいい？"],
      "es-MX": ["Dame una pista", "Necesito ayuda", "¿Qué digo?"],
      fr: ["Donne-moi un indice", "J'ai besoin d'aide", "Qu'est-ce que je dis ?"],
    },
    response: { en: "Hint", ja: "ヒント", "es-MX": "Pista", fr: "Indice" },
  },
  {
    name: "help_repeat",
    tool: "get_help",
    description: "Repeat the CityQuest character's last line at normal speed.",
    fixedArgs: { type: "repeat" },
    utterances: {
      en: ["Repeat that", "Say that again", "Can you repeat?"],
      ja: ["もう一度お願いします", "もう一回", "もう一度言ってください"],
      "es-MX": ["Repite eso", "Otra vez, por favor", "¿Puedes repetir?"],
      fr: ["Répète", "Encore une fois", "Tu peux répéter ?"],
    },
    response: { en: "Again", ja: "もう一度", "es-MX": "Otra vez", fr: "Encore" },
  },
  {
    name: "help_slower",
    tool: "get_help",
    description: "Repeat the CityQuest character's last line slowly.",
    fixedArgs: { type: "slower" },
    utterances: {
      en: ["Slower please", "Say it slower", "Can you say that slowly?"],
      ja: ["ゆっくりお願いします", "ゆっくり言ってください", "もっとゆっくり"],
      "es-MX": ["Más despacio, por favor", "Dilo más lento", "¿Puedes hablar más despacio?"],
      fr: ["Plus lentement, s'il te plaît", "Parle plus lentement", "Tu peux le dire lentement ?"],
    },
    response: { en: "Slower", ja: "ゆっくり", "es-MX": "Más despacio", fr: "Plus lentement" },
  },
];

export const INTENTS: Intent[] = [...sceneIntents, ...helpIntents];

/** Speech-recognition hints. The host budgets ~10 terms across all apps, so most useful first. */
export const ASR_VOCABULARY = [
  "CityQuest",
  "sumimasen",
  "kudasai",
  "onegaishimasu",
  "ikura desu ka",
  "okaikei",
  "doko desu ka",
  "kekkou desu",
  "wakarimashita",
  "arigatou gozaimasu",
];

export function buildManifest(url: string) {
  return {
    schemaVersion: 1,
    id: "com.cityquest.tokyo",
    version: "0.2.0",
    name: "CityQuest",
    summary: "Rehearse beginner Japanese for a Tokyo trip by talking to characters at a station, restaurant and market.",
    publisher: { id: "pub_cityquest", name: "CityQuest" },
    runtime: { kind: "remote-mcp", url },
    tools: [
      {
        name: "start_scene",
        title: TOOL_TEXT.start_scene.title,
        description: TOOL_TEXT.start_scene.description,
        inputSchema: {
          type: "object",
          properties: { scene: { type: "string", enum: [...SCENES], description: TOOL_TEXT.start_scene.sceneArg } },
          required: ["scene"],
        },
      },
      {
        name: "respond",
        title: TOOL_TEXT.respond.title,
        description: TOOL_TEXT.respond.description,
        inputSchema: {
          type: "object",
          properties: {
            utterance: { type: "string", minLength: 1, maxLength: 500, description: TOOL_TEXT.respond.utteranceArg },
          },
          required: ["utterance"],
        },
      },
      {
        name: "get_help",
        title: TOOL_TEXT.get_help.title,
        description: TOOL_TEXT.get_help.description,
        inputSchema: {
          type: "object",
          properties: { type: { type: "string", enum: ["hint", "repeat", "slower"], description: TOOL_TEXT.get_help.typeArg } },
          required: ["type"],
        },
      },
    ],
    intents: INTENTS,
    asr: { vocabulary: ASR_VOCABULARY },
  };
}
