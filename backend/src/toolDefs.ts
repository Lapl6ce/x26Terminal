/**
 * Single source of truth for what the VoiceOS agent is told.
 * Used by the MCP server (src/mcp.ts) AND to generate voiceos/voiceos.integration.json
 * (npm run manifest), so the two can never drift apart.
 *
 * VoiceOS has no system-prompt field; per its docs, tool descriptions are "the agent's
 * routing rule", property descriptions steer argument filling, intents give fast routing
 * for short commands, and asr.vocabulary gives speech-recognition hints.
 */

export const PLAYER_LANGUAGES = "the city's language (Japanese, French, English or Mexican Spanish), romaji, English, or a mix";

export const CITIES = ["tokyo", "paris", "nyc", "mexico"] as const;
export const SCENES = ["station", "restaurant", "market"] as const;
type City = (typeof CITIES)[number];
type Scene = (typeof SCENES)[number];

export const TOOL_TEXT = {
  start_scene: {
    title: "Start a CityQuest scene",
    description: [
      "CityQuest is a voice game for rehearsing travel conversations in Tokyo (Japanese), Paris (French), New York (English) and Mexico City (Spanish).",
      "Use this tool when the player asks to start, go to, visit, play, restart or switch to a CityQuest place, in any language.",
      "Scenes: station = train station / estación / gare / 駅. restaurant = restaurante / レストラン. market = street market / mercado / marché / 市場.",
      "Cities: tokyo = Tokyo / Tokio / 東京. paris = Paris / París / パリ. nyc = New York / Nueva York / ニューヨーク. mexico = Mexico City / Ciudad de México / CDMX / メキシコシティ.",
      "Pass city only when the player names one; otherwise omit it and the current city is kept. If the player names only a city, ask which place: station, restaurant or market.",
      "After it returns, read the returned line aloud exactly as written (it is in the city's language), then stop and let the player answer.",
      "Do not translate it, explain it or add commentary.",
    ].join(" "),
    sceneArg: "Which place: station, restaurant or market. Map the player's words in any language to one of these three IDs.",
    cityArg: "Optional city: tokyo, paris, nyc or mexico. Omit to keep the current city.",
  },
  respond: {
    title: "Say something to the CityQuest character",
    description: [
      "Use this for EVERY line the player says while a CityQuest scene is active, unless they clearly ask for a hint, to repeat, to go slower, or to start or switch scenes or cities.",
      `The player may speak ${PLAYER_LANGUAGES}.`,
      "IMPORTANT: pass the player's EXACT words as transcribed, in the language they used, including mistakes.",
      "Do not translate, correct, summarise, complete, answer for the player or reply as the character yourself.",
      "After it returns, read the returned line aloud exactly as written, then stop and wait for the player.",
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
      "For repeat or slower, read the returned line aloud exactly as written.",
      "For hint, tell the player the returned hint briefly.",
    ].join(" "),
    typeArg: "hint, repeat or slower",
  },
} as const;

type Lang = "en" | "ja" | "es-MX" | "fr";
type Intent = {
  name: string;
  tool: string;
  description: string;
  fixedArgs: Record<string, string>;
  utterances: Record<Lang, string[]>;
  response: Record<Lang, string>;
};

const SCENE_WORDS: Record<Scene, Record<Lang, { to: string; label: string }>> = {
  station: {
    en: { to: "the train station", label: "Station" },
    ja: { to: "駅", label: "駅" },
    "es-MX": { to: "la estación", label: "Estación" },
    fr: { to: "la gare", label: "Gare" },
  },
  restaurant: {
    en: { to: "the restaurant", label: "Restaurant" },
    ja: { to: "レストラン", label: "レストラン" },
    "es-MX": { to: "el restaurante", label: "Restaurante" },
    fr: { to: "le restaurant", label: "Restaurant" },
  },
  market: {
    en: { to: "the street market", label: "Market" },
    ja: { to: "市場", label: "市場" },
    "es-MX": { to: "el mercado", label: "Mercado" },
    fr: { to: "le marché", label: "Marché" },
  },
};

const CITY_WORDS: Record<City, Record<Lang, string>> = {
  tokyo: { en: "Tokyo", ja: "東京", "es-MX": "Tokio", fr: "Tokyo" },
  paris: { en: "Paris", ja: "パリ", "es-MX": "París", fr: "Paris" },
  nyc: { en: "New York", ja: "ニューヨーク", "es-MX": "Nueva York", fr: "New York" },
  mexico: { en: "Mexico City", ja: "メキシコシティ", "es-MX": "la Ciudad de México", fr: "Mexico" },
};

// "a + el" -> "al", "à + le" -> "au", "à + la" -> "à la"
const esTo = (x: string) => (x.startsWith("el ") ? "al " + x.slice(3) : "a " + x);
const frTo = (x: string) => (x.startsWith("le ") ? "au " + x.slice(3) : "à " + x);
const frLabel = { station: "de la gare", restaurant: "du restaurant", market: "du marché" } as const;
const esLabel = { station: "de la estación", restaurant: "del restaurante", market: "del mercado" } as const;

/** Scene only: keeps the current city. */
function sceneIntent(scene: Scene): Intent {
  const w = SCENE_WORDS[scene];
  return {
    name: `start_${scene}`,
    tool: "start_scene",
    description: `Start the CityQuest ${scene} scene in the current city.`,
    fixedArgs: { scene },
    utterances: {
      en: [`Start the ${scene} scene`, `Go to ${w.en.to}`, `Take me to ${w.en.to} in CityQuest`],
      ja: [`${w.ja.to}のシーンを始めて`, `${w.ja.to}に行きたい`],
      "es-MX": [`Empieza la escena ${esLabel[scene]}`, `Vamos ${esTo(w["es-MX"].to)}`],
      fr: [`Commence la scène ${frLabel[scene]}`, `Va ${frTo(w.fr.to)}`],
    },
    response: { en: w.en.label, ja: w.ja.label, "es-MX": w["es-MX"].label, fr: w.fr.label },
  };
}

/** City + scene. */
function cityIntent(city: City, scene: Scene): Intent {
  const w = SCENE_WORDS[scene];
  const c = CITY_WORDS[city];
  const de = (x: string) => (x.startsWith("la ") ? "de " + x : "de " + x); // "de la Ciudad de México", "de París"
  return {
    name: `start_${city}_${scene}`,
    tool: "start_scene",
    description: `Start the CityQuest ${scene} scene in ${c.en}.`,
    fixedArgs: { scene, city },
    utterances: {
      en: [`Go to ${w.en.to} in ${c.en}`, `Start the ${c.en} ${scene} scene`],
      ja: [`${c.ja}の${w.ja.to}に行きたい`, `${c.ja}の${w.ja.to}のシーンを始めて`],
      "es-MX": [`Vamos ${esTo(w["es-MX"].to)} ${de(c["es-MX"])}`, `Llévame ${esTo(w["es-MX"].to)} en ${c["es-MX"]}`],
      fr: [`Va ${frTo(w.fr.to)} de ${c.fr}`, `Emmène-moi ${frTo(w.fr.to)} à ${c.fr}`],
    },
    response: {
      en: `${c.en} · ${w.en.label}`,
      ja: `${c.ja}・${w.ja.label}`,
      "es-MX": `${c["es-MX"].replace(/^la /, "")} · ${w["es-MX"].label}`,
      fr: `${c.fr} · ${w.fr.label}`,
    },
  };
}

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

export const INTENTS: Intent[] = [
  ...SCENES.map(sceneIntent),
  ...CITIES.flatMap((c) => SCENES.map((s) => cityIntent(c, s))),
  ...helpIntents,
];

/** Speech-recognition hints. The host budgets ~10 terms across all apps, so most useful first. */
export const ASR_VOCABULARY = [
  "CityQuest",
  "sumimasen",
  "kudasai",
  "ikura desu ka",
  "okaikei",
  "s'il vous plaît",
  "l'addition",
  "Ciudad de México",
  "la cuenta",
  "cuánto cuesta",
];

export function buildManifest(url: string) {
  return {
    schemaVersion: 1,
    id: "com.cityquest.tokyo",
    version: "0.3.0",
    name: "CityQuest",
    summary: "Rehearse travel conversations in Tokyo, Paris, New York and Mexico City at a station, restaurant and market.",
    publisher: { id: "pub_cityquest", name: "CityQuest" },
    runtime: { kind: "remote-mcp", url },
    tools: [
      {
        name: "start_scene",
        title: TOOL_TEXT.start_scene.title,
        description: TOOL_TEXT.start_scene.description,
        inputSchema: {
          type: "object",
          properties: {
            scene: { type: "string", enum: [...SCENES], description: TOOL_TEXT.start_scene.sceneArg },
            city: { type: "string", enum: [...CITIES], description: TOOL_TEXT.start_scene.cityArg },
          },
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
