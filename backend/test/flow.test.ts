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
  "sessionId", "scene", "speechId", "reply", "replyLang", "speechRate", "translation", "hint",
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
    FRONTEND_ORIGIN: ORIGIN,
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
    check("initial scene is map", s.scene === "map" && s.sessionId === "demo");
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
      check("off-goal reply does not complete", !r.isError && s.completed === false && !s.stamps.includes(scene), r);
      check("respond updates reply, lastUtterance, clears hint, speechId+1, speed 1",
        s.reply === r.text && s.lastUtterance === wrongFirst && s.hint === "" && s.speechId === id1 + 1 && s.speechRate === 1 && s.translation.length > 0);

      for (const [i, u] of turns.entries()) {
        r = await call(client, "respond", { utterance: u });
        check(`turn ${i + 1} ok`, !r.isError, r);
      }
      s = await state(base);
      const c = (await (await fetch(`${base}/health`)).json(), s);
      check("goal met -> completed=true", s.completed === true);
      check("stamp added once", s.stamps.filter((x: string) => x === scene).length === 1, s.stamps);
      const entry = s.passport.filter((p: any) => p.scene === scene);
      check("passport entry added once with brief's fields",
        entry.length === 1 && JSON.stringify(Object.keys(entry[0]).sort()) === JSON.stringify(["culture", "phrases", "scene", "trapAlert"]) && entry[0].phrases.length === 3, entry);
      check("culture/trap revealed match passport", JSON.stringify(c.culture) === JSON.stringify(entry[0]?.culture) && JSON.stringify(c.trapAlert) === JSON.stringify(entry[0]?.trapAlert));

      r = await call(client, "respond", { utterance: turns[turns.length - 1] });
      s = await state(base);
      check("talking after completion keeps completed=true and no duplicates",
        s.completed === true && s.stamps.filter((x: string) => x === scene).length === 1 && s.passport.filter((p: any) => p.scene === scene).length === 1);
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
    check("no duplicate stamp after replay", s.stamps.length === 3 && new Set(s.stamps).size === 3, s.stamps);
    check("no duplicate passport entry after replay", s.passport.length === 3, s.passport.map((p: any) => p.scene));

    console.log("\nInvalid input");
    const snap = JSON.stringify(await state(base));
    const bad: [string, Record<string, unknown>][] = [
      ["start_scene unknown scene", { scene: "airport" }],
      ["start_scene map", { scene: "map" }],
      ["start_scene missing arg", {}],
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
      s.scene === "map" && s.stamps.length === 0 && s.passport.length === 0 && s.reply === "" && s.speechId === idBefore, s);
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
    check("invalid content: error names the problems", /INVALID CONTENT/.test(output()) && /restaurant/.test(output()) && /extra/.test(output()), output());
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
    const ok = await generateReply({ mode: "mock", timeoutMs: 8000 } as any, {
      sceneId: "station", scene: PLACEHOLDER_CONTENT.station, history: [], utterance: "where is shibuya",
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
    const runs: [string, "station" | "restaurant" | "market", string[]][] = [
      ["es station", "station", ["¿Dónde está la estación de Shibuya?", "Gracias, entendido"]],
      ["fr station", "station", ["Où est la gare de Shibuya ?", "Merci, d'accord"]],
      ["es restaurant", "restaurant", ["Quisiera un ramen, por favor", "La cuenta, por favor"]],
      ["fr restaurant", "restaurant", ["Je voudrais des sushis", "L'addition, s'il vous plaît"]],
      ["es market accept", "market", ["¿Cuánto cuesta esto?", "Sí, me lo llevo"]],
      ["fr market decline", "market", ["C'est combien ?", "Non merci, trop cher"]],
      ["en market", "market", ["How much is this?", "No thanks"]],
      ["ja station", "station", ["渋谷駅はどこですか？", "わかりました、ありがとうございます"]],
    ];
    for (const [label, scene, us] of runs) {
      const h: any[] = [];
      const met = us.map((u) => {
        const r = mockReply({ sceneId: scene, scene: PLACEHOLDER_CONTENT[scene], history: h, utterance: u });
        h.push({ role: "player", text: u }, { role: "character", text: r.reply });
        return r.goalMet;
      });
      check(`${label}: completes on the last turn only`, met.join() === "false,true", met);
    }
    const early = mockReply({ sceneId: "restaurant", scene: PLACEHOLDER_CONTENT.restaurant, history: [], utterance: "La cuenta, por favor" });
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
