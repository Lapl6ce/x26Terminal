import fs from "node:fs";
import { z } from "zod";
import { PLACEHOLDER_CONTENT } from "./placeholders.js";

/** City and scene IDs, exactly as in the brief. */
export const CITY_IDS = ["tokyo", "paris", "nyc", "mexico"] as const;
export type CityId = (typeof CITY_IDS)[number];
export const CITY_LANG: Record<CityId, string> = { tokyo: "ja-JP", paris: "fr-FR", nyc: "en-US", mexico: "es-MX" };

export const SCENE_IDS = ["station", "restaurant", "market"] as const;
export type SceneId = (typeof SCENE_IDS)[number];
export const SceneIdSchema = z.enum(SCENE_IDS);

const text = z.string().trim().min(1);

// Strict objects: unknown fields are reported, because the brief forbids adding shared fields.
export const PhraseSchema = z.strictObject({
  text,
  pronunciation: text,
  meaning: text,
});

export const CultureSchema = z.strictObject({
  home: text,
  here: text,
  action: text,
});

export const TrapAlertSchema = z.strictObject({
  title: text,
  advice: text,
  sourceUrl: z.url({ protocol: /^https?$/ }),
  sourceDate: text, // a date, or "date not listed"
});

export const SceneContentSchema = z.strictObject({
  goal: text,
  opening: text,
  openingTranslation: z.string().trim(), // may be empty only for nyc (checked below)
  hint: text,
  replyLang: text,
  phrases: z.array(PhraseSchema).length(3, "each scene needs exactly 3 phrases"),
  culture: CultureSchema.nullable(),
  trapAlert: TrapAlertSchema.nullable(),
});

export const CityContentSchema = z.strictObject({
  station: SceneContentSchema,
  restaurant: SceneContentSchema,
  market: SceneContentSchema,
});

export const ContentSchema = z
  .strictObject({
    tokyo: CityContentSchema,
    paris: CityContentSchema,
    nyc: CityContentSchema,
    mexico: CityContentSchema,
  })
  .superRefine((c, ctx) => {
    for (const city of CITY_IDS) {
      for (const scene of SCENE_IDS) {
        const s = c[city][scene];
        if (s.replyLang !== CITY_LANG[city]) {
          ctx.addIssue({ code: "custom", path: [city, scene, "replyLang"], message: `must be "${CITY_LANG[city]}" for ${city}` });
        }
        if (city !== "nyc" && s.openingTranslation === "") {
          ctx.addIssue({ code: "custom", path: [city, scene, "openingTranslation"], message: "may only be empty for nyc" });
        }
      }
    }
  });

export type Phrase = z.infer<typeof PhraseSchema>;
export type Culture = z.infer<typeof CultureSchema>;
export type TrapAlert = z.infer<typeof TrapAlertSchema>;
export type SceneContent = z.infer<typeof SceneContentSchema>;
export type CityContent = z.infer<typeof CityContentSchema>;
export type Content = z.infer<typeof ContentSchema>;

export type ContentSource = "file" | "placeholder";
export interface LoadedContent {
  content: Content;
  source: ContentSource;
  path: string;
  warnings: string[];
}

export class ContentError extends Error {}

function formatIssues(err: z.ZodError): string {
  return err.issues
    .map((i) => `  - ${i.path.length ? i.path.join(".") : "(root)"}: ${i.message}`)
    .join("\n");
}

function softWarnings(c: Content): string[] {
  const w: string[] = [];
  for (const city of CITY_IDS) {
    for (const scene of SCENE_IDS) {
      const s = c[city][scene];
      const id = `${city}.${scene}`;
      if (city !== "tokyo") {
        if (s.culture === null) w.push(`${id}.culture is null (allowed; nothing to reveal)`);
        if (s.trapAlert === null) w.push(`${id}.trapAlert is null (allowed; nothing to reveal)`);
        continue;
      }
    if (!/[぀-ヿ一-龯]/.test(s.opening)) w.push(`${id}.opening contains no Japanese characters`);
    if (s.culture === null) w.push(`${id}.culture is null (allowed; nothing to reveal)`);
    if (s.trapAlert === null) w.push(`${id}.trapAlert is null (allowed; nothing to reveal)`);
    }
  }
  return w;
}

/**
 * Loads content/content.json.
 * - Missing file: labelled placeholders from backend/src/placeholders.ts.
 * - Present but invalid: throws ContentError with every problem listed (never silently falls back).
 */
export function loadContent(filePath: string): LoadedContent {
  if (!fs.existsSync(filePath)) {
    return {
      content: PLACEHOLDER_CONTENT,
      source: "placeholder",
      path: filePath,
      warnings: [`${filePath} not found: using PLACEHOLDER content from backend/src/placeholders.ts`],
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (e) {
    throw new ContentError(`content file ${filePath} is not valid JSON: ${(e as Error).message}`);
  }
  const parsed = ContentSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ContentError(
      `content file ${filePath} does not match the brief's content.json format:\n${formatIssues(parsed.error)}`,
    );
  }
  return { content: parsed.data, source: "file", path: filePath, warnings: softWarnings(parsed.data) };
}
