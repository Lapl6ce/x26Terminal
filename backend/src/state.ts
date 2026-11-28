import type { AiInput, AiResult, Turn } from "./ai.js";
import type { CityId, Content, Culture, Phrase, SceneId, TrapAlert } from "./content.js";

export type SceneState = "map" | SceneId;

export interface Stamp {
  city: CityId;
  scene: SceneId;
}

export interface PassportEntry {
  city: CityId;
  scene: SceneId;
  phrases: Phrase[];
  culture: Culture | null;
  trapAlert: TrapAlert | null;
}

/** Exactly the GET /state shape from the brief. Do not add or rename fields. */
export interface PublicState {
  sessionId: "demo";
  city: CityId;
  scene: SceneState;
  speechId: number;
  reply: string;
  replyLang: string;
  speechRate: number;
  translation: string;
  hint: string;
  lastUtterance: string;
  phrases: Phrase[];
  culture: Culture | null;
  trapAlert: TrapAlert | null;
  completed: boolean;
  stamps: Stamp[];
  passport: PassportEntry[];
}

export class GameError extends Error {}

export const MAX_UTTERANCE_CHARS = 500;

function initialState(speechId = 0): PublicState {
  return {
    sessionId: "demo",
    city: "tokyo",
    scene: "map",
    speechId,
    reply: "",
    replyLang: "ja-JP",
    speechRate: 1,
    translation: "",
    hint: "",
    lastUtterance: "",
    phrases: [],
    culture: null,
    trapAlert: null,
    completed: false,
    stamps: [],
    passport: [],
  };
}

type Generate = (input: AiInput) => Promise<AiResult>;

/**
 * The single in-memory demo session. All progress decisions live here, not in the AI.
 * Mutations are serialised so overlapping MCP calls can't interleave, and every
 * mutation builds the next state first and commits only on success.
 */
export class Game {
  private s: PublicState = initialState();
  private history: Turn[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly content: Content,
    private readonly generate: Generate,
  ) {}

  snapshot(): PublicState {
    return structuredClone(this.s);
  }

  private serial<T>(fn: () => Promise<T> | T): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** city omitted = keep the current city (brief v2). */
  startScene(scene: SceneId, city?: CityId): Promise<string> {
    return this.serial(() => {
      const nextCity = city ?? this.s.city;
      const c = this.content[nextCity][scene];
      const next: PublicState = {
        ...this.s,
        city: nextCity,
        scene,
        speechId: this.s.speechId + 1,
        reply: c.opening,
        replyLang: c.replyLang,
        speechRate: 1,
        translation: c.openingTranslation,
        hint: "",
        lastUtterance: "",
        phrases: structuredClone(c.phrases),
        culture: null,
        trapAlert: null,
        completed: false,
      };
      this.s = next;
      this.history = [{ role: "character", text: c.opening }];
      return c.opening;
    });
  }

  respond(utterance: string): Promise<string> {
    return this.serial(async () => {
      const scene = this.activeScene();
      const city = this.s.city;
      const u = utterance.trim();
      if (!u) throw new GameError("utterance is empty. Pass the player's exact words.");
      if (u.length > MAX_UTTERANCE_CHARS) throw new GameError(`utterance is longer than ${MAX_UTTERANCE_CHARS} characters`);

      const c = this.content[city][scene];
      // Any failure here propagates before we touch state.
      const ai = await this.generate({ city, sceneId: scene, scene: c, history: [...this.history], utterance: u });

      // The scene could not have changed (calls are serialised), but double-check before commit.
      if (this.s.scene !== scene || this.s.city !== city) throw new GameError("scene changed during the reply; try again");

      const next: PublicState = {
        ...this.s,
        speechId: this.s.speechId + 1,
        reply: ai.reply,
        speechRate: 1,
        translation: ai.translation,
        hint: "",
        lastUtterance: u,
        stamps: [...this.s.stamps],
        passport: [...this.s.passport],
      };

      // Code, not the model, controls progress: only the first goalMet in an attempt counts.
      if (ai.goalMet && !this.s.completed) {
        next.completed = true;
        next.culture = structuredClone(c.culture);
        next.trapAlert = structuredClone(c.trapAlert);
        if (!next.stamps.some((st) => st.city === city && st.scene === scene)) next.stamps.push({ city, scene });
        if (!next.passport.some((p) => p.city === city && p.scene === scene)) {
          next.passport.push({
            city,
            scene,
            phrases: structuredClone(c.phrases),
            culture: structuredClone(c.culture),
            trapAlert: structuredClone(c.trapAlert),
          });
        }
      }

      this.s = next;
      this.history = [...this.history, { role: "player" as const, text: u }, { role: "character" as const, text: ai.reply }].slice(-24);
      return ai.reply;
    });
  }

  help(type: "hint" | "repeat" | "slower"): Promise<string> {
    return this.serial(() => {
      const scene = this.activeScene();
      if (type === "hint") {
        const hint = this.content[this.s.city][scene].hint;
        this.s = { ...this.s, hint }; // shown, not spoken: speechId unchanged
        return hint;
      }
      if (!this.s.reply) throw new GameError("there is no character reply to repeat yet");
      this.s = { ...this.s, speechId: this.s.speechId + 1, speechRate: type === "slower" ? 0.75 : 1 };
      return this.s.reply;
    });
  }

  reset(): Promise<PublicState> {
    return this.serial(() => {
      this.s = initialState(this.s.speechId);
      this.history = [];
      return this.snapshot();
    });
  }

  private activeScene(): SceneId {
    if (this.s.scene === "map")
      throw new GameError("No scene is active. Call start_scene first with station, restaurant or market (and optionally a city: tokyo, paris, nyc or mexico).");
    return this.s.scene;
  }
}
