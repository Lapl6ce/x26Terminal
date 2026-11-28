/**
 * End-to-end mock-mode flow test. Starts the real server on a random local port
 * and drives it through the official MCP client, exactly like VoiceOS would.
 * Usage: npm test   (optionally CONTENT_PATH=... npm test)
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, "..");
const ADMIN = "test-admin-token";
const ORIGIN = "https://frontend.example";
let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, cond: unknown, detail?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL ${name}${detail !== undefined ? `  -> ${JSON.stringify(detail)}` : ""}`);
  }
}

async function startServer(env: Record<string, string>): Promise<{ proc: ChildProcess; base: string; output: () => string }> {
  const port = 20000 + Math.floor(Math.random() * 20000);
  let out = "";
  const proc = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: backendDir,
    env: { PATH: process.env.PATH!, HOME: process.env.HOME!, PORT: String(port), HOST: "127.0.0.1", AI_MODE: "mock", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout!.on("data", (d) => (out += d));
  proc.stderr!.on("data", (d) => (out += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) return { proc, base, output: () => out };
    try {
      if ((await fetch(`${base}/health`)).ok) return { proc, base, output: () => out };
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start:\n${out}`);
}

async function waitExit(proc: ChildProcess) {
  if (proc.exitCode !== null) return proc.exitCode;
  return new Promise<number | null>((r) => proc.on("exit", (c) => r(c)));
}

async function mcpClient(base: string, token?: string) {
  const client = new Client({ name: "cityquest-test", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: token ? { headers: { authorization: `Bearer ${token}` } } : undefined,
  });
  await client.connect(transport);
  return client;
}

type Call = { text: string; isError: boolean };
async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Call> {
  const r: any = await client.callTool({ name, arguments: args });
  return { text: r.content?.map((c: any) => c.text).join("") ?? "", isError: !!r.isError };
}

async function state(base: string) {
  return (await fetch(`${base}/state`)).json() as Promise<any>;
}

async function reset(base: string) {
  return fetch(`${base}/reset`, { method: "POST", headers: { authorization: `Bearer ${ADMIN}` } });
}

const STATE_KEYS = [
  "sessionId", "city", "scene", "speechId", "reply", "replyLang", "speechRate", "translation", "hint",
  "lastUtterance", "phrases", "culture", "trapAlert", "completed", "stamps", "passport",
].sort();

const SCRIPTS: Record<string, { wrongFirst: string; turns: string[] }> = {
  station: { wrongFirst: "hello", turns: ["Sumimasen, Shibuya eki wa doko desu ka?", "wakarimashita, arigatou gozaimasu"] },
  restaurant: { wrongFirst: "okaikei onegaishimasu", turns: ["ラーメンをください", "お会計お願いします"] },
  market: { wrongFirst: "kekkou desu", turns: ["kore wa ikura desu ka?", "kekkou desu"] },
};

async function main() {
  const contentPath = process.env.CONTENT_PATH;
  const { proc, base, output } = await startServer({
    ADMIN_TOKEN: ADMIN,
    FRONTEND_ORIGIN: `${ORIGIN}, https://second.example`,
    ...(contentPath ? { CONTENT_PATH: contentPath } : {}),
  });
  try {
    const health = await (await fetch(`${base}/health`)).json();
    console.log(`\nServer up at ${base}, content=${health.content}, ai=${health.aiMode}\n`);
    const client = await mcpClient(base);

    console.log("Tools");
    const tools = (await client.listTools()).tools;
    check("lists exactly start_scene, respond, get_help", JSON.stringify(tools.map((t) => t.name).sort()) === JSON.stringify(["get_help", "respond", "start_scene"]));
    const respondTool = tools.find((t) => t.name === "respond");
    check("respond description demands exact words", /exact words/i.test(respondTool?.description ?? ""));
    const manifest = JSON.parse(fs.readFileSync(path.join(backendDir, "voiceos", "voiceos.integration.json"), "utf8"));
    for (const t of tools) {
      const m = manifest.tools.find((x: any) => x.name === t.name);
      check(`manifest ${t.name} description matches server`, m && m.description === t.description && m.title === t.title);
      check(`manifest ${t.name} arg descriptions match server`,
        m && JSON.stringify(Object.fromEntries(Object.entries(m.inputSchema.properties).map(([k, v]: any) => [k, v.description]))) ===
          JSON.stringify(Object.fromEntries(Object.entries((t.inputSchema as any).properties).map(([k, v]: any) => [k, v.description]))));
    }

    console.log("\nInitial state and no-scene errors");
    let s = await state(base);
    check("/state has exactly the brief's fields", JSON.stringify(Object.keys(s).sort()) === JSON.stringify(STATE_KEYS), Object.keys(s));
    check("initial scene is map, city tokyo", s.scene === "map" && s.sessionId === "demo" && s.city === "tokyo");
    let r = await call(client, "respond", { utterance: "konnichiwa" });
    check("respond rejected with no active scene", r.isError && /no scene is active/i.test(r.text), r);
    r = await call(client, "get_help", { type: "hint" });
    check("get_help rejected with no active scene", r.isError && /no scene is active/i.test(r.text), r);
    check("failed calls left state unchanged", JSON.stringify(await state(base)) === JSON.stringify(s));

    for (const scene of ["station", "restaurant", "market"] as const) {
      console.log(`\nScene: ${scene}`);
      const before = await state(base);
      r = await call(client, "start_scene", { scene });
      s = await state(base);
      check("start_scene returns opening text", !r.isError && r.text.length > 0 && r.text === s.reply, r);
      check("opening sets scene, speed 1, phrases, completed=false, culture/trap null",
        s.scene === scene && s.speechRate === 1 && s.phrases.length === 3 && s.completed === false && s.culture === null && s.trapAlert === null && s.hint === "" && s.lastUtterance === "");
      check("opening increments speechId", s.speechId === before.speechId + 1);
      check("omitted city keeps tokyo, replyLang ja-JP", s.city === "tokyo" && s.replyLang === "ja-JP");

      const id0 = s.speechId;
      r = await call(client, "get_help", { type: "hint" });
      s = await state(base);
      check("hint returns text, sets hint, does not change speechId", !r.isError && r.text.length > 0 && s.hint === r.text && s.speechId === id0, r);

      const opening = s.reply;
      r = await call(client, "get_help", { type: "slower" });
      s = await state(base);
      check("slower returns last reply at 0.75, speechId+1", r.text === opening && s.speechRate === 0.75 && s.speechId === id0 + 1);
      r = await call(client, "get_help", { type: "repeat" });
      s = await state(base);
      check("repeat returns last reply at 1, speechId+1", r.text === opening && s.speechRate === 1 && s.speechId === id0 + 2);

      const { wrongFirst, turns } = SCRIPTS[scene];
      const id1 = s.speechId;
      r = await call(client, "respond", { utterance: wrongFirst });
      s = await state(base);
      check("off-goal reply does not complete", !r.isError && s.completed === false && !s.stamps.some((x: any) => x.scene === scene), r);
      check("respond updates reply, lastUtterance, clears hint, speechId+1, speed 1",
        s.reply === r.text && s.lastUtterance === wrongFirst && s.hint === "" && s.speechId === id1 + 1 && s.speechRate === 1 && s.translation.length > 0);

      for (const [i, u] of turns.entries()) {
        r = await call(client, "respond", { utterance: u });
        check(`turn ${i + 1} ok`, !r.isError, r);
      }
      s = await state(base);
      const c = (await (await fetch(`${base}/health`)).json(), s);
      check("goal met -> completed=true", s.completed === true);
      check("stamp {city, scene} added once", s.stamps.filter((x: any) => x.city === "tokyo" && x.scene === scene).length === 1 &&
        s.stamps.every((x: any) => JSON.stringify(Object.keys(x).sort()) === '["city","scene"]'), s.stamps);
      const entry = s.passport.filter((p: any) => p.city === "tokyo" && p.scene === scene);
      check("passport entry added once with brief's fields",
        entry.length === 1 && JSON.stringify(Object.keys(entry[0]).sort()) === JSON.stringify(["city", "culture", "phrases", "scene", "trapAlert"]) && entry[0].phrases.length === 3, entry);
      check("culture/trap revealed match passport", JSON.stringify(c.culture) === JSON.stringify(entry[0]?.culture) && JSON.stringify(c.trapAlert) === JSON.stringify(entry[0]?.trapAlert));

      r = await call(client, "respond", { utterance: turns[turns.length - 1] });
      s = await state(base);
      check("talking after completion keeps completed=true and no duplicates",
        s.completed === true && s.stamps.filter((x: any) => x.scene === scene).length === 1 && s.passport.filter((p: any) => p.scene === scene).length === 1);
    }

    console.log("\nReplay (duplicate prevention)");
    const preReplay = await state(base);
    await call(client, "start_scene", { scene: "station" });
    s = await state(base);
    check("replay resets completed and hides culture/trap", s.completed === false && s.culture === null && s.trapAlert === null);
    check("replay keeps stamps and passport", JSON.stringify(s.stamps) === JSON.stringify(preReplay.stamps) && s.passport.length === preReplay.passport.length);
    r = await call(client, "respond", { utterance: "wakarimashita" });
    s = await state(base);
    check("replay history cleared (ack before asking does not complete)", s.completed === false, s.completed);
    for (const u of SCRIPTS.station.turns) await call(client, "respond", { utterance: u });
    s = await state(base);
    check("replay completes again", s.completed === true);
    check("no duplicate stamp after replay", s.stamps.length === 3 && new Set(s.stamps.map((x: any) => x.city + "/" + x.scene)).size === 3, s.stamps);
    check("no duplicate passport entry after replay", s.passport.length === 3, s.passport.map((p: any) => p.scene));

    console.log("\nCities (via MCP)");
    const CITY_SCRIPTS: Record<string, Record<string, string[]>> = {
      paris: { station: ["Où est la gare ?", "Merci, d'accord"], restaurant: ["Je voudrais une crêpe", "L'addition, s'il vous plaît"], market: ["C'est combien ?", "Je le prends"] },
      nyc: { station: ["Excuse me, where is Penn Station?", "Got it, thanks"], restaurant: ["Can I get a burger, please?", "Can I get the check?"], market: ["How much is this?", "No thanks"] },
      mexico: { station: ["¿Dónde está el metro?", "Entendido, gracias"], restaurant: ["Quisiera una torta, por favor", "La cuenta, por favor"], market: ["¿Cuánto cuesta?", "No, gracias"] },
    };
    const LANG: Record<string, string> = { paris: "fr-FR", nyc: "en-US", mexico: "es-MX" };
    for (const [city, scenes] of Object.entries(CITY_SCRIPTS)) {
      for (const [scene, turns] of Object.entries(scenes)) {
        // First scene of each city names the city; later ones omit it to test "keep current city".
        const args = scene === "station" ? { scene, city } : { scene };
        r = await call(client, "start_scene", args);
        s = await state(base);
        check(`${city}/${scene}: start sets city ${scene === "station" ? "(explicit)" : "(kept)"} and replyLang`,
          !r.isError && s.city === city && s.scene === scene && s.replyLang === LANG[city] && s.reply === r.text, { r, city: s.city, lang: s.replyLang });
        check(`${city}/${scene}: translation rule`, city === "nyc" ? s.translation === "" : s.translation.length > 0);
        for (const u of turns) await call(client, "respond", { utterance: u });
        s = await state(base);
        check(`${city}/${scene}: completes with stamp and passport entry`, s.completed === true &&
          s.stamps.filter((x: any) => x.city === city && x.scene === scene).length === 1 &&
          s.passport.filter((p: any) => p.city === city && p.scene === scene).length === 1);
      }
    }
    check("12 unique stamps and passport entries across 4 cities", s.stamps.length === 12 && new Set(s.stamps.map((x: any) => x.city + "/" + x.scene)).size === 12 && s.passport.length === 12, s.stamps.length);
    await call(client, "start_scene", { scene: "market", city: "paris" });
    for (const u of CITY_SCRIPTS.paris.market) await call(client, "respond", { utterance: u });
    s = await state(base);
    check("replaying a city scene adds no duplicates", s.stamps.length === 12 && s.passport.length === 12);
    r = await call(client, "get_help", { type: "hint" });
    check("hint comes from the current city", !r.isError && /combien/i.test(r.text), r);
    r = await call(client, "start_scene", { scene: "station", city: "tokyo" });
    s = await state(base);
    check("switching back to tokyo works", s.city === "tokyo" && s.replyLang === "ja-JP" && r.text === s.reply);

    console.log("\nInvalid input");
    const snap = JSON.stringify(await state(base));
    const bad: [string, Record<string, unknown>][] = [
      ["start_scene unknown scene", { scene: "airport" }],
      ["start_scene map", { scene: "map" }],
      ["start_scene missing arg", {}],
      ["start_scene unknown city", { scene: "market", city: "london" }],
      ["start_scene city wrong type", { scene: "market", city: 7 }],
    ];
    for (const [label, args] of bad) {
      r = await call(client, "start_scene", args).catch((e) => ({ text: String(e), isError: true }));
      check(`${label} rejected`, r.isError, r);
    }
    for (const [label, args] of [
      ["respond empty string", { utterance: "" }],
      ["respond whitespace only", { utterance: "   " }],
      ["respond too long", { utterance: "a".repeat(501) }],
      ["respond wrong type", { utterance: 42 }],
    ] as [string, Record<string, unknown>][]) {
      r = await call(client, "respond", args).catch((e) => ({ text: String(e), isError: true }));
      check(`${label} rejected`, r.isError, r);
    }
    r = await call(client, "get_help", { type: "translate" }).catch((e) => ({ text: String(e), isError: true }));
    check("get_help unknown type rejected", r.isError, r);
    check("invalid calls left state unchanged", JSON.stringify(await state(base)) === snap);

    console.log("\nHTTP limits, CORS, reset");
    let res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "x".repeat(20_000) } }),
    });
    check("oversized /mcp body -> 413", res.status === 413, res.status);
    res = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
    check("malformed JSON -> 400", res.status === 400, res.status);
    res = await fetch(`${base}/mcp`);
    check("GET /mcp -> 405", res.status === 405, res.status);
    res = await fetch(`${base}/state`, { headers: { origin: ORIGIN } });
    check("CORS allows configured origin", res.headers.get("access-control-allow-origin") === ORIGIN, res.headers.get("access-control-allow-origin"));
    res = await fetch(`${base}/state`, { headers: { origin: "https://second.example" } });
    check("CORS allows a second listed origin", res.headers.get("access-control-allow-origin") === "https://second.example");
    res = await fetch(`${base}/state`, { headers: { origin: "https://evil.example" } });
    check("CORS refuses other origins", res.headers.get("access-control-allow-origin") === null);
    res = await fetch(`${base}/reset`, { method: "POST", headers: { origin: ORIGIN } });
    check("reset has no CORS header", res.headers.get("access-control-allow-origin") === null);
    // fetch() silently drops a custom Host header, so use node:http here.
    const hostStatus = await new Promise<number>((resolve, reject) => {
      const u = new URL(`${base}/state`);
      http.get({ host: u.hostname, port: u.port, path: u.pathname, headers: { host: "evil.example" } }, (rr) => {
        rr.resume();
        resolve(rr.statusCode ?? 0);
      }).on("error", reject);
    });
    check("unknown Host header rejected (DNS rebinding)", hostStatus === 421, hostStatus);

    res = await fetch(`${base}/reset`, { method: "POST" });
    check("reset without token -> 401", res.status === 401);
    res = await fetch(`${base}/reset`, { method: "POST", headers: { authorization: "Bearer wrong" } });
    check("reset with wrong token -> 401", res.status === 401);
    check("unauthorised reset left state unchanged", JSON.stringify(await state(base)) === snap);
    const idBefore = (await state(base)).speechId;
    res = await reset(base);
    s = await state(base);
    check("reset with token -> 200", res.status === 200);
    check("reset returns to map, clears stamps/passport, preserves speechId",
      s.scene === "map" && s.city === "tokyo" && s.stamps.length === 0 && s.passport.length === 0 && s.reply === "" && s.speechId === idBefore, s);
    r = await call(client, "respond", { utterance: "hello" });
    check("respond rejected after reset", r.isError);
    await client.close();
  } finally {
    proc.kill("SIGTERM");
    await waitExit(proc);
  }

  console.log("\nSeparate processes: MCP token and invalid content");
  {
    const { proc, base } = await startServer({ MCP_TOKEN: "mcp-secret", ADMIN_TOKEN: ADMIN });
    try {
      const res = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      check("MCP_TOKEN set: /mcp without token -> 401", res.status === 401, res.status);
      const c = await mcpClient(base, "mcp-secret");
      check("MCP_TOKEN set: client with token connects", (await c.listTools()).tools.length === 3);
      await c.close();
    } finally {
      proc.kill("SIGTERM");
      await waitExit(proc);
    }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-"));
    const bad = path.join(dir, "content.json");
    fs.writeFileSync(bad, JSON.stringify({ station: { goal: "x" }, extra: 1 }));
    const { proc, output } = await startServer({ CONTENT_PATH: bad });
    const code = await waitExit(proc);
    check("invalid content: server refuses to start", code === 1, code);
    check("invalid content: error names the problems", /INVALID CONTENT/.test(output()) && /tokyo/.test(output()) && /paris/.test(output()) && /extra/.test(output()), output());
    fs.rmSync(dir, { recursive: true });
  }

  console.log("\nAI failure handling (in-process)");
  {
    const { Game } = await import("../src/state.js");
    const { PLACEHOLDER_CONTENT } = await import("../src/placeholders.js");
    const { AiError, AiResultSchema, generateReply } = await import("../src/ai.js");
    let mode: "throw" | "bad" | "ok" = "throw";
    const g = new Game(PLACEHOLDER_CONTENT, async () => {
      if (mode === "throw") throw new AiError("AI call timed out after 8000 ms");
      const raw = mode === "bad" ? { reply: "", goalMet: "yes" } : { reply: "はい", translation: "Yes", goalMet: true };
      const p = AiResultSchema.safeParse(raw);
      if (!p.success) throw new AiError("invalid");
      return p.data;
    });
    await g.startScene("market");
    const before = JSON.stringify(g.snapshot());
    const threw = await g.respond("ikura?").then(() => false, () => true);
    check("AI timeout/error -> respond fails, state unchanged", threw && JSON.stringify(g.snapshot()) === before);
    mode = "bad";
    const threw2 = await g.respond("ikura?").then(() => false, () => true);
    check("invalid AI JSON -> respond fails, state unchanged", threw2 && JSON.stringify(g.snapshot()) === before);
    mode = "ok";
    await g.respond("a");
    await g.respond("b");
    const snap = g.snapshot();
    check("model saying goalMet twice adds one stamp/passport entry", snap.stamps.length === 1 && snap.passport.length === 1);
    const { generateReply: gen } = await import("../src/ai.js");
    // Empty translation is only allowed for English-language cities.
    const origFetch = globalThis.fetch;
    let threwEmpty = false;
    try {
      globalThis.fetch = (async () => new Response(JSON.stringify({ content: [{ type: "text", text: '{"reply":"Bonjour","translation":"","goalMet":false}' }] }), { status: 200 })) as any;
      await gen({ mode: "anthropic", model: "x", anthropicKey: "x", timeoutMs: 1000 } as any,
        { city: "paris", sceneId: "market", scene: PLACEHOLDER_CONTENT.paris.market, history: [], utterance: "combien ?" });
    } catch (e) {
      threwEmpty = e instanceof AiError;
    } finally {
      globalThis.fetch = origFetch;
    }
    check("empty AI translation rejected for a non-English city", threwEmpty);
    const ok = await generateReply({ mode: "mock", timeoutMs: 8000 } as any, {
      city: "tokyo", sceneId: "station", scene: PLACEHOLDER_CONTENT.tokyo.station, history: [], utterance: "where is shibuya",
    });
    check("generateReply mock output validates", AiResultSchema.safeParse(ok).success && ok.goalMet === false);
  }

  console.log("\nVoiceOS manifest vs documented limits");
  {
    const { buildManifest } = await import("../src/toolDefs.js");
    const file = JSON.parse(fs.readFileSync(path.join(backendDir, "voiceos", "voiceos.integration.json"), "utf8"));
    check("manifest file is up to date (npm run manifest)", JSON.stringify(file) === JSON.stringify(buildManifest(file.runtime.url)));
    check("required top-level fields", ["schemaVersion", "id", "version", "name", "summary", "publisher", "runtime", "tools"].every((k) => k in file) && file.schemaVersion === 1);
    check("summary 1-140 chars", file.summary.length >= 1 && file.summary.length <= 140, file.summary.length);
    check("runtime is remote-mcp over https", file.runtime.kind === "remote-mcp" && /^https:\/\//.test(file.runtime.url));
    check("tool names snake_case and unique", file.tools.every((t: any) => /^[a-z][a-z0-9_]*$/.test(t.name)) && new Set(file.tools.map((t: any) => t.name)).size === file.tools.length);
    const toolNames = new Set(file.tools.map((t: any) => t.name));
    const intents = file.intents as any[];
    check("at most 30 intents, unique valid names", intents.length <= 30 && new Set(intents.map((i) => i.name)).size === intents.length && intents.every((i) => /^[a-z][a-z0-9_]{0,63}$/.test(i.name)));
    check("intent tools exist", intents.every((i) => toolNames.has(i.tool)));
    check("intent descriptions 1-1000 chars", intents.every((i) => i.description.length >= 1 && i.description.length <= 1000));
    check("intent utterances: 1-20 langs, 1-20 per lang, <=500 chars", intents.every((i) => {
      const langs = Object.entries(i.utterances) as [string, string[]][];
      return langs.length >= 1 && langs.length <= 20 && langs.every(([, us]) => us.length >= 1 && us.length <= 20 && us.every((u) => u.trim().length > 0 && u.length <= 500));
    }));
    check("intent covers en, ja, es-MX, fr with a response each", intents.every((i) => ["en", "ja", "es-MX", "fr"].every((l) => i.utterances[l]?.length && typeof i.response[l] === "string" && i.response[l].length <= 500)));
    check("every required tool input is fixed in each intent", intents.every((i) => {
      const tool = file.tools.find((t: any) => t.name === i.tool);
      return tool.inputSchema.required.every((r: string) => i.fixedArgs && r in i.fixedArgs && tool.inputSchema.properties[r].enum.includes(i.fixedArgs[r]));
    }));
    check("no placeholders without slots", intents.every((i) => !JSON.stringify([i.utterances, i.response]).match(/\{[a-z_]+\}/)));
    const vocab = file.asr.vocabulary as string[];
    check("asr.vocabulary <=50 terms, 1-80 chars, no commas", vocab.length <= 50 && vocab.every((v) => v.trim().length >= 1 && v.length <= 80 && !/[,\x00-\x1f]/.test(v)));
  }

  console.log("\nMultilingual mock judge (es-MX, fr, en, ja)");
  {
    const { mockReply } = await import("../src/ai.js");
    const { PLACEHOLDER_CONTENT } = await import("../src/placeholders.js");
    type Sc = "station" | "restaurant" | "market";
    type Ci = "tokyo" | "paris" | "nyc" | "mexico";
    const runs: [string, Ci, Sc, string[]][] = [
      ["mexico station", "mexico", "station", ["¿Dónde está el metro Zócalo?", "Gracias, entendido"]],
      ["paris station", "paris", "station", ["Où est la gare de Lyon ?", "Merci, d'accord"]],
      ["mexico restaurant", "mexico", "restaurant", ["Quisiera unos tacos, por favor", "La cuenta, por favor"]],
      ["paris restaurant", "paris", "restaurant", ["Je voudrais un croissant", "L'addition, s'il vous plaît"]],
      ["mexico market accept", "mexico", "market", ["¿Cuánto cuesta esto?", "Sí, me lo llevo"]],
      ["paris market decline", "paris", "market", ["C'est combien ?", "Non merci, trop cher"]],
      ["nyc market", "nyc", "market", ["How much is this?", "No thanks"]],
      ["nyc restaurant", "nyc", "restaurant", ["Can I get a bagel, please?", "Can I get the check?"]],
      ["tokyo station", "tokyo", "station", ["渋谷駅はどこですか？", "わかりました、ありがとうございます"]],
      ["tokyo market, English speech", "tokyo", "market", ["How much is this?", "No thanks"]],
    ];
    for (const [label, city, scene, us] of runs) {
      const h: any[] = [];
      const results = us.map((u) => {
        const r = mockReply({ city, sceneId: scene, scene: PLACEHOLDER_CONTENT[city][scene], history: h, utterance: u });
        h.push({ role: "player", text: u }, { role: "character", text: r.reply });
        return r;
      });
      check(`${label}: completes on the last turn only`, results.map((r) => r.goalMet).join() === "false,true", results);
      check(`${label}: translation ${city === "nyc" ? "empty" : "present"}`, results.every((r) => (city === "nyc" ? r.translation === "" : r.translation.length > 0)));
    }
    // Two different opening questions per scene -> two different replies, both still complete the scene.
    const variant = (city: Ci, scene: Sc, first: string, second: string) => {
      const h: any[] = [];
      const a = mockReply({ city, sceneId: scene, scene: PLACEHOLDER_CONTENT[city][scene], history: h, utterance: first });
      h.push({ role: "player", text: first }, { role: "character", text: a.reply });
      const b = mockReply({ city, sceneId: scene, scene: PLACEHOLDER_CONTENT[city][scene], history: h, utterance: second });
      return { first: a.reply, met: [a.goalMet, b.goalMet].join() };
    };
    const VARIANTS: [Ci, Sc, string, string, string][] = [
      ["tokyo", "station", "すみません、渋谷駅はどこですか？", "トイレはどこですか？", "わかりました"],
      ["tokyo", "station", "Shibuya eki wa doko desu ka?", "Toire wa doko desu ka?", "arigatou gozaimasu"],
      ["tokyo", "station", "Where is Shibuya station?", "Where is the toilet?", "Got it, thanks"],
      ["tokyo", "market", "これはいくらですか？", "このお茶はいくらですか？", "けっこうです"],
      ["tokyo", "market", "Kore wa ikura desu ka?", "Kono ocha wa ikura desu ka?", "kore o kudasai"],
      ["tokyo", "market", "How much is this?", "How much is this tea?", "No thank you"],
      ["paris", "station", "Où est la gare ?", "Où sont les toilettes ?", "Merci"],
      ["paris", "market", "C'est combien ?", "Ce thé, c'est combien ?", "Non merci"],
      ["nyc", "station", "Where is Penn Station?", "Where is the restroom?", "Thanks"],
      ["nyc", "market", "How much is this?", "How much is the tea?", "I'll take it"],
      ["mexico", "station", "¿Dónde está el metro?", "¿Dónde está el baño?", "Gracias"],
      ["mexico", "market", "¿Cuánto cuesta esto?", "¿Cuánto cuesta el té?", "Me lo llevo"],
    ];
    for (const [city, scene, a, b, end] of VARIANTS) {
      const ra = variant(city, scene, a, end);
      const rb = variant(city, scene, b, end);
      check(`${city}/${scene} two lines, two replies: "${a}" vs "${b}"`, ra.first !== rb.first && ra.met === "false,true" && rb.met === "false,true", { ra, rb });
    }
    const lines = (c: Ci) => mockReply({ city: c, sceneId: "market", scene: PLACEHOLDER_CONTENT[c].market, history: [], utterance: "combien / cuánto / how much / いくら" }).reply;
    check("mock replies are in each city's language", /円/.test(lines("tokyo")) && /euros/.test(lines("paris")) && /dollars/.test(lines("nyc")) && /pesos/.test(lines("mexico")));
    const early = mockReply({ city: "mexico", sceneId: "restaurant", scene: PLACEHOLDER_CONTENT.mexico.restaurant, history: [], utterance: "La cuenta, por favor" });
    check("es bill before ordering does not complete", early.goalMet === false);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) {
    console.log("Failures:\n" + failures.map((f) => `  - ${f}`).join("\n"));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
