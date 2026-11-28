/**
 * PLACEHOLDER CONTENT, used only while content/content.json does not exist.
 *
 * This is NOT the real content. The content workstream owns content/content.json.
 * These lines are rough, unreviewed stand-ins so the backend can be tested end to end.
 * Every English field is tagged [PLACEHOLDER] so it can't be mistaken for reviewed content.
 * (Openings are left untagged because the frontend speaks them aloud.)
 * Culture and trap entries are deliberately null: we don't invent sourced material.
 */
import type { CityContent, Content, Phrase, SceneContent } from "./content.js";

const P = "[PLACEHOLDER] ";
const GOALS = {
  station: `${P}Ask for directions to a place and acknowledge the answer`,
  restaurant: `${P}Order an item and ask for the bill`,
  market: `${P}Ask a price, then politely accept or decline`,
};

type SceneSeed = { opening: string; openingTranslation: string; hint: string; phrases: [string, string, string][] };

function scene(goal: string, replyLang: string, seed: SceneSeed): SceneContent {
  return {
    goal,
    opening: seed.opening,
    openingTranslation: seed.openingTranslation ? P + seed.openingTranslation : "",
    hint: P + seed.hint,
    replyLang,
    phrases: seed.phrases.map(([text, pronunciation, meaning]): Phrase => ({ text, pronunciation, meaning: P + meaning })),
    culture: null,
    trapAlert: null,
  };
}

function city(replyLang: string, seeds: Record<"station" | "restaurant" | "market", SceneSeed>): CityContent {
  return {
    station: scene(GOALS.station, replyLang, seeds.station),
    restaurant: scene(GOALS.restaurant, replyLang, seeds.restaurant),
    market: scene(GOALS.market, replyLang, seeds.market),
  };
}

export const PLACEHOLDER_CONTENT: Content = {
  tokyo: city("ja-JP", {
    station: {
      opening: "いらっしゃいませ。どうしましたか？",
      openingTranslation: "Hello. How can I help you?",
      hint: 'Try asking where something is, e.g. "Shibuya wa doko desu ka?"',
      phrases: [
        ["〜はどこですか？", "~ wa doko desu ka?", "Where is ~?"],
        ["わかりました", "wakarimashita", "I understand"],
        ["ありがとうございます", "arigatou gozaimasu", "Thank you"],
      ],
    },
    restaurant: {
      opening: "いらっしゃいませ。ご注文はお決まりですか？",
      openingTranslation: "Welcome. Are you ready to order?",
      hint: 'Name a dish and add "kudasai", e.g. "Ramen o kudasai."',
      phrases: [
        ["〜をください", "~ o kudasai", "~, please"],
        ["お会計お願いします", "okaikei onegaishimasu", "The bill, please"],
        ["ごちそうさまでした", "gochisousama deshita", "Thank you for the meal"],
      ],
    },
    market: {
      opening: "いらっしゃい！どうぞ見てってください！",
      openingTranslation: "Welcome! Please take a look!",
      hint: 'Point at something and ask "Kore wa ikura desu ka?"',
      phrases: [
        ["これはいくらですか？", "kore wa ikura desu ka?", "How much is this?"],
        ["これをください", "kore o kudasai", "I'll take this, please"],
        ["けっこうです", "kekkou desu", "No, thank you"],
      ],
    },
  }),
  paris: city("fr-FR", {
    station: {
      opening: "Bonjour ! Je peux vous aider ?",
      openingTranslation: "Hello! Can I help you?",
      hint: 'Ask where something is, e.g. "Où est la gare de Lyon ?"',
      phrases: [
        ["Où est … ?", "oo eh", "Where is …?"],
        ["Je comprends", "zhuh kom-prahn", "I understand"],
        ["Merci beaucoup", "mair-see boh-koo", "Thank you very much"],
      ],
    },
    restaurant: {
      opening: "Bonsoir ! Vous avez choisi ?",
      openingTranslation: "Good evening! Have you decided?",
      hint: 'Name a dish with "Je voudrais …, s\'il vous plaît."',
      phrases: [
        ["Je voudrais …, s'il vous plaît", "zhuh voo-dreh … seel voo pleh", "I would like …, please"],
        ["L'addition, s'il vous plaît", "lah-dee-syon seel voo pleh", "The bill, please"],
        ["Merci", "mair-see", "Thank you"],
      ],
    },
    market: {
      opening: "Bonjour ! Regardez, tout est frais !",
      openingTranslation: "Hello! Look, everything is fresh!",
      hint: 'Point at something and ask "C\'est combien ?"',
      phrases: [
        ["C'est combien ?", "seh kom-byan", "How much is it?"],
        ["Je le prends", "zhuh luh prahn", "I'll take it"],
        ["Non merci", "nohn mair-see", "No, thank you"],
      ],
    },
  }),
  nyc: city("en-US", {
    station: {
      opening: "Hey, you look a little lost. Need a hand?",
      openingTranslation: "",
      hint: 'Ask where something is, e.g. "Excuse me, where is Penn Station?"',
      phrases: [
        ["Excuse me, where is …?", "ex-KYOOZ mee, wair iz", "Polite way to ask for a place"],
        ["Got it, thanks", "GOT-it, thanks", "I understand, thank you"],
        ["Thank you", "THANK-yoo", "Thank you"],
      ],
    },
    restaurant: {
      opening: "Hi there! What can I get you?",
      openingTranslation: "",
      hint: 'Order with "Can I get …, please?"',
      phrases: [
        ["Can I get …, please?", "kan eye get … pleez", "Polite way to order"],
        ["Can I get the check?", "kan eye get thuh chek", "Asking for the bill"],
        ["Thanks", "thanks", "Thank you"],
      ],
    },
    market: {
      opening: "Hey! Take a look, everything's fresh today.",
      openingTranslation: "",
      hint: 'Point at something and ask "How much is this?"',
      phrases: [
        ["How much is this?", "how MUCH iz this", "Asking the price"],
        ["I'll take it", "eyel TAYK it", "I'll buy it"],
        ["No thanks", "noh THANKS", "Polite no"],
      ],
    },
  }),
  mexico: city("es-MX", {
    station: {
      opening: "¡Buenas! ¿En qué le puedo ayudar?",
      openingTranslation: "Hi! How can I help you?",
      hint: 'Ask where something is, e.g. "¿Dónde está el metro Zócalo?"',
      phrases: [
        ["¿Dónde está …?", "DON-deh es-TAH", "Where is …?"],
        ["Entendido, gracias", "en-ten-DEE-doh, GRAH-syahs", "Understood, thanks"],
        ["Muchas gracias", "MOO-chahs GRAH-syahs", "Thank you very much"],
      ],
    },
    restaurant: {
      opening: "¡Buenas tardes! ¿Ya sabe qué va a pedir?",
      openingTranslation: "Good afternoon! Do you know what you'd like?",
      hint: 'Order with "Quisiera …, por favor."',
      phrases: [
        ["Quisiera …, por favor", "kee-SYEH-rah … por fah-VOR", "I would like …, please"],
        ["La cuenta, por favor", "lah KWEN-tah por fah-VOR", "The bill, please"],
        ["Gracias", "GRAH-syahs", "Thank you"],
      ],
    },
    market: {
      opening: "¡Pásele, pásele! ¿Qué le damos?",
      openingTranslation: "Come on in! What can we get you?",
      hint: 'Point at something and ask "¿Cuánto cuesta?"',
      phrases: [
        ["¿Cuánto cuesta?", "KWAN-toh KWES-tah", "How much does it cost?"],
        ["Me lo llevo", "meh loh YEH-voh", "I'll take it"],
        ["No, gracias", "noh GRAH-syahs", "No, thank you"],
      ],
    },
  }),
};
