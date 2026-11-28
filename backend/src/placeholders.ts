/**
 * PLACEHOLDER CONTENT, used only while content/content.json does not exist.
 *
 * This is NOT the real content. The content workstream owns content/content.json.
 * These lines are rough, unreviewed stand-ins so the backend can be tested end to end.
 * Every string is tagged [PLACEHOLDER] so it can't be mistaken for reviewed content.
 * Culture and trap entries are deliberately null: we don't invent sourced material.
 */
import type { Content } from "./content.js";

const P = "[PLACEHOLDER] ";

export const PLACEHOLDER_CONTENT: Content = {
  station: {
    goal: `${P}Ask for directions to a place and acknowledge the answer`,
    opening: "いらっしゃいませ。どうしましたか？",
    openingTranslation: `${P}Hello. How can I help you?`,
    hint: `${P}Try asking where something is, e.g. "Shibuya wa doko desu ka?"`,
    replyLang: "ja-JP",
    phrases: [
      { text: "〜はどこですか？", pronunciation: "~ wa doko desu ka?", meaning: `${P}Where is ~?` },
      { text: "わかりました", pronunciation: "wakarimashita", meaning: `${P}I understand` },
      { text: "ありがとうございます", pronunciation: "arigatou gozaimasu", meaning: `${P}Thank you` },
    ],
    culture: null,
    trapAlert: null,
  },
  restaurant: {
    goal: `${P}Order an item and ask for the bill`,
    opening: "いらっしゃいませ。ご注文はお決まりですか？",
    openingTranslation: `${P}Welcome. Are you ready to order?`,
    hint: `${P}Name a dish and add "kudasai", e.g. "Ramen o kudasai."`,
    replyLang: "ja-JP",
    phrases: [
      { text: "〜をください", pronunciation: "~ o kudasai", meaning: `${P}~, please` },
      { text: "お会計お願いします", pronunciation: "okaikei onegaishimasu", meaning: `${P}The bill, please` },
      { text: "ごちそうさまでした", pronunciation: "gochisousama deshita", meaning: `${P}Thank you for the meal` },
    ],
    culture: null,
    trapAlert: null,
  },
  market: {
    goal: `${P}Ask a price, then politely accept or decline`,
    opening: "いらっしゃい！どうぞ見てってください！",
    openingTranslation: `${P}Welcome! Please take a look!`,
    hint: `${P}Point at something and ask "Kore wa ikura desu ka?"`,
    replyLang: "ja-JP",
    phrases: [
      { text: "これはいくらですか？", pronunciation: "kore wa ikura desu ka?", meaning: `${P}How much is this?` },
      { text: "これをください", pronunciation: "kore o kudasai", meaning: `${P}I'll take this, please` },
      { text: "けっこうです", pronunciation: "kekkou desu", meaning: `${P}No, thank you` },
    ],
    culture: null,
    trapAlert: null,
  },
};
