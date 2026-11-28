# CityQuest backend

The MCP server, the single in-memory demo session and the AI replies for CityQuest. The contract is `docs/briefs.md` (the brief, v2: four cities).

```
Player -> VoiceOS -> POST /mcp -> game state -> frontend polls GET /state
```

> **Content status:** if `content/content.json` is missing, the server uses **placeholder** content from `src/placeholders.ts`. Every placeholder string is tagged `[PLACEHOLDER]`, and culture and trap entries are `null`. `GET /health` reports `"content":"placeholder"` or `"file"`. If the file exists but is invalid, the server **refuses to start** and lists every problem.

## Quick start (local, mock AI)

Requires Node 20.12 or later.

```bash
cd backend
npm install
cp .env.example .env        # then set ADMIN_TOKEN (openssl rand -hex 32)
npm run dev                 # http://127.0.0.1:8787
npm test                    # full mock flow + manifest checks, starts its own server
npm run check-content       # validate content/content.json against the brief
```

## Endpoints

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/mcp` | optional `Authorization: Bearer $MCP_TOKEN` | MCP, stateless Streamable HTTP, JSON responses. 16 kB body limit. GET and DELETE return 405. |
| GET | `/state` | none | The brief's state object. CORS only for `FRONTEND_ORIGIN`. |
| POST | `/reset` | `Authorization: Bearer $ADMIN_TOKEN` | Returns to the initial state. Keeps `speechId`. No CORS. |
| GET | `/health` | none | `{ok, content, aiMode}`. Contains no secrets. |

### MCP tools (each returns text)
- `start_scene(scene, city?)`: `station`, `restaurant` or `market`, plus an optional city: `tokyo`, `paris`, `nyc` or `mexico`. If the city is omitted, the current one is kept. Returns the opening line in the city's language.
- `respond(utterance)`: the player's **exact** words (1 to 500 characters). Returns the character's reply in the city's language: `ja-JP`, `fr-FR`, `en-US` or `es-MX`. The tool description tells the VoiceOS agent not to translate or rewrite them.
- `get_help(type)`: `hint` sets and returns the hint and doesn't change `speechId`. `repeat` replays at speed 1 and `slower` at 0.75; both increment `speechId`.

`respond` and `get_help` return an `isError` result saying "No scene is active" until a scene starts. Any failed call, including an AI error or timeout, leaves the state unchanged.

### Manual test with curl

```bash
B=http://127.0.0.1:8787
H=(-H 'content-type: application/json' -H 'accept: application/json, text/event-stream')
call() { curl -s "${H[@]}" $B/mcp -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}"; echo; }

call start_scene '{"scene":"market"}'
call respond '{"utterance":"kore wa ikura desu ka?"}'
call get_help '{"type":"slower"}'
call respond '{"utterance":"kekkou desu"}'
curl -s $B/state | jq '{scene,speechId,speechRate,completed,stamps}'
curl -s -X POST -H "authorization: Bearer $ADMIN_TOKEN" $B/reset | jq .scene
```

The MCP Inspector also works: `npx @modelcontextprotocol/inspector`, transport "Streamable HTTP", URL `http://127.0.0.1:8787/mcp`.

## Game rules (enforced in code, not by the model)

- The AI returns `{reply, translation, goalMet}`, validated with zod. Invalid output or a timeout counts as a failed call.
- The first `goalMet: true` in an attempt sets `completed=true` and reveals culture and trap. It also adds the `{city, scene}` stamp and passport entry, **only if not already present**. That allows 12 in total. A later `goalMet` in the same attempt and replays never duplicate them.
- `start_scene` clears history, `lastUtterance` and `hint`.
- Calls are serialised, so overlapping VoiceOS calls can't interleave.

## AI providers

Pick a provider with `AI_MODE`:

- **`mock`** (the default) is a deterministic keyword judge. It accepts Japanese, romaji and English, and never judges pronunciation. Good for demos and tests.
- **`anthropic`** needs `ANTHROPIC_API_KEY` and `AI_MODEL`. It uses the Messages API.
- **`openai`** needs `OPENAI_API_KEY` and `AI_MODEL`. It uses Chat Completions in JSON mode.

Set `AI_MODEL` to a current model ID from your provider's docs. There's no built-in default, so a stale model name can't slip in.

The prompt is built from the scene content (goal, opening and phrases), the last 12 turns and the new utterance. The utterance is passed as quoted data, and the model is told to ignore instructions inside it. Each call has a timeout of `AI_TIMEOUT_MS`, 8000 ms by default. Errors are logged without request bodies or keys.

## VoiceOS connection

Sources: [docs.voiceos.com manifest reference](https://docs.voiceos.com/integrations/reference/manifest.md), [How it works](https://docs.voiceos.com/integrations/how-it-works.md), [Build with code](https://docs.voiceos.com/integrations/build-with-code.md), [Limits](https://docs.voiceos.com/integrations/reference/limits.md). Checked 2026-11-28.

VoiceOS integrations are a folder containing `voiceos.integration.json`. The `remote-mcp` runtime connects to a Streamable-HTTP MCP server at `runtime.url`. That matches this server.

1. Deploy over HTTPS (see below). Then regenerate the manifest with your URL: `npm run manifest -- https://YOUR_DOMAIN/mcp`. **Don't hand-edit `voiceos/voiceos.integration.json`.** Everything the VoiceOS agent is told lives in `src/toolDefs.ts`, and both the server and the manifest are built from it. That file holds:
   - the tool descriptions
   - the intents, with example phrases in en, ja, es-MX and fr
   - the speech-recognition vocabulary

   `npm test` fails if the manifest and the server drift apart, or if the manifest breaks a documented VoiceOS limit.
2. Validate the manifest: `bunx @voiceos/integration-sdk validate voiceos/voiceos.integration.json`. Fix whatever it reports. **This hasn't been run yet**, because Bun and the SDK aren't installed here.
3. In the VoiceOS app, go to **Settings → Agent Mode → Integrations → Install from folder** and pick `backend/voiceos/`. After any edit, use **Reload**.
4. Say something like "Start the market scene in CityQuest" and watch `GET /state` change.

Notes:
- **Not documented, so unverified:**
  - whether `runtime.url` should include the `/mcp` path (the docs example uses a bare origin)
  - whether `permissions.network` is needed for `remote-mcp`
- **Languages:** players can speak Japanese, romaji, English, Mexican Spanish or French. The character always replies in Japanese, and the `translation` field is in English, per the brief. VoiceOS has no system-prompt field, so the agent is steered by tool descriptions, intents and `asr.vocabulary`.
- The manifest has no `confirmation` on any tool. The docs ask for confirmation on "acting" tools, but these only change in-memory game state, and a confirmation dialog every turn would break the voice flow. Change this if the validator or reviewers insist.
- **VoiceOS auth for `/mcp` — WARNING.** The docs describe `auth.kind: "apiKey"` values being injected as **environment variables**, which applies to local servers. They don't document how, or whether, VoiceOS sends credentials to a `remote-mcp` server, so there's no documented way to make it send our `MCP_TOKEN` header. **So unless VoiceOS turns out to support headers, `/mcp` has to run with `MCP_TOKEN` unset, which leaves it UNPROTECTED.** Anyone who finds the URL can drive the demo game. They can't read secrets or call the AI beyond normal use, but they can spend AI credits. Mitigations:
  - use an unguessable hostname or path
  - add a Caddy rate limit
  - keep `AI_MODE=mock` until demo time
  - shut the server down after the hackathon

  The server logs a warning at startup while `MCP_TOKEN` is unset.

## Hetzner deployment (HTTPS)

**Don't deploy until the project owner approves.** These are the steps to follow once they do.

1. **Server:** use a Hetzner Cloud CX22 (or similar) running Ubuntu 24.04, logged in with an SSH key only. In the Hetzner Cloud firewall, allow inbound 22, 80 and 443 only. Point a DNS `A` record, such as `cityquest.example.com`, at the server IP.
2. **Base setup:**
   ```bash
   apt update && apt -y upgrade
   adduser --system --group --home /opt/cityquest cityquest
   curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt -y install nodejs
   apt -y install caddy        # Ubuntu 24.04 ships caddy; or use Caddy's official apt repo
   ```
3. **Code:** copy the repo to `/opt/cityquest/app`, with `backend/` and `content/` side by side. Then run:
   ```bash
   cd /opt/cityquest/app/backend && npm ci && npm run build && npm test
   install -m 600 -o cityquest /dev/null /etc/cityquest.env   # then edit it (values from .env.example)
   ```
   In `/etc/cityquest.env`, set:
   - `ALLOWED_HOSTS=cityquest.example.com,localhost,127.0.0.1`
   - `FRONTEND_ORIGIN=https://<your Lovable domain>`
   - `ADMIN_TOKEN`
   - `AI_*`
   - `HOST=127.0.0.1`
4. **systemd** (`/etc/systemd/system/cityquest.service`):
   ```ini
   [Unit]
   Description=CityQuest backend
   After=network-online.target
   [Service]
   User=cityquest
   WorkingDirectory=/opt/cityquest/app/backend
   EnvironmentFile=/etc/cityquest.env
   ExecStart=/usr/bin/node dist/index.js
   Restart=on-failure
   NoNewPrivileges=true
   ProtectSystem=strict
   ProtectHome=true
   PrivateTmp=true
   [Install]
   WantedBy=multi-user.target
   ```
   Then run `systemctl daemon-reload && systemctl enable --now cityquest && journalctl -u cityquest -f`.
5. **Caddy** (`/etc/caddy/Caddyfile`). Caddy gets the Let's Encrypt certificate automatically:
   ```
   cityquest.example.com {
       request_body {
           max_size 64KB
       }
       reverse_proxy 127.0.0.1:8787
   }
   ```
   Then run `systemctl reload caddy`.
6. **Verify from outside:**
   - `curl https://cityquest.example.com/health` should show `content:"file"` once the real content is present.
   - Run the curl calls above against `https://cityquest.example.com`.
   - Check that `curl http://SERVER_IP:8787` fails, which confirms the server isn't publicly bound.
7. **Reset during the demo:** `curl -X POST -H "authorization: Bearer $ADMIN_TOKEN" https://cityquest.example.com/reset`. Run it from your laptop, never from the frontend.

## Files

- `src/index.ts`: startup, config summary (no secrets) and the content load.
- `src/config.ts`: environment schema.
- `src/content.ts`: zod schema for `content.json`, the loader and placeholder fallback.
- `src/placeholders.ts`: labelled placeholder content.
- `src/state.ts`: game rules and the demo session.
- `src/ai.ts`: `generateReply()`, the prompt, providers and mock.
- `src/mcp.ts`: tool definitions.
- `src/app.ts`: Express routes, CORS, auth, limits.
- `test/flow.test.ts`: the end-to-end mock flow.
- `voiceos/voiceos.integration.json`: the VoiceOS manifest template.
