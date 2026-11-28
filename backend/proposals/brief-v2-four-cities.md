# CityQuest Shared Brief

## Project
A voice-played travel rehearsal game for a Canadian visiting Tokyo, Paris, New York or Mexico City.

## Workstreams
Each works separately and can't see the others' conversations.
- **Frontend (Lovable):** map, scene, passport and speech playback. No game logic, AI calls or database.
- **Backend (`backend/`, for Hetzner):** MCP server, game state and AI replies.
- **Content (`content/`):** `content.json` and `sources.md`. Nimble can find or check sources. Humans review the output.

Flow: Player → VoiceOS → `POST /mcp` → state changes → frontend polls `GET /state` → shows and speaks the reply.

## Cities
| ID | Name | Local language | `replyLang` |
|---|---|---|---|
| `tokyo` | Tokyo | Japanese | `ja-JP` |
| `paris` | Paris | French | `fr-FR` |
| `nyc` | New York | English | `en-US` |
| `mexico` | Mexico City | Spanish | `es-MX` |

The player practises the city's local language. Hints, translations, culture and trap notes are in English.

## Scenes
Every city has the same three scenes.

| ID | Name | Player goal |
|---|---|---|
| `station` | Train Station | Ask for directions to a place and acknowledge the answer |
| `restaurant` | Restaurant | Order an item and ask for the bill |
| `market` | Street Market | Ask a price, then politely accept or decline |

Aim for 2-4 player turns. Accept simple wording. Never judge pronunciation. All cities and scenes can be played in any order.

## content/content.json
Top level: `{"tokyo":C,"paris":C,"nyc":C,"mexico":C}`

C: `{"station":S,"restaurant":S,"market":S}`

S:
```json
{"goal":"","opening":"","openingTranslation":"","hint":"","replyLang":"ja-JP","phrases":[{"text":"","pronunciation":"","meaning":""}],"culture":null,"trapAlert":null}
```
- `opening`: the character's line in the city's local language
- `openingTranslation`: English. For `nyc`, it may be an empty string.
- `replyLang`: the city's value from the Cities table
- 3 phrases per scene
- `culture`: null or `{"home":"","here":"","action":""}` (`home` = Canada, `here` = the city)
- `trapAlert`: null or `{"title":"","advice":"","sourceUrl":"","sourceDate":""}`
- Sources go in `content/sources.md`, grouped by city and scene. Never invent them. Use null for unsupported culture or trap content, and "date not listed" for undated trap sources.

## MCP tools
Each returns text. Only VoiceOS calls them.
- `start_scene(scene, city?)`: accepts a scene ID and an optional city ID and returns the opening. If `city` is omitted, the current city is used.
- `respond(utterance)`: accepts the player's exact words, without translation or rewriting, and returns the character's reply.
- `get_help(type)`: `hint`, `repeat` or `slower`. Returns the hint or the last character reply.

`respond` and `get_help` fail with a clear error if no scene is active.

## GET /state
```json
{"sessionId":"demo","city":"tokyo","scene":"map","speechId":0,"reply":"","replyLang":"ja-JP","speechRate":1,"translation":"","hint":"","lastUtterance":"","phrases":[],"culture":null,"trapAlert":null,"completed":false,"stamps":[],"passport":[]}
```
- `city`: `tokyo`, `paris`, `nyc` or `mexico`. It is the city of the active or most recent scene, and `tokyo` initially. The frontend shows this city.
- `scene`: `map`, `station`, `restaurant` or `market`
- `stamps`: array of `{"city":"","scene":""}`
- `passport`: array of `{"city":"","scene":"","phrases":[],"culture":null,"trapAlert":null}`, using the content formats above

## Game rules
- One in-memory demo session.
- `start_scene` sets `city`, and clears conversation history, heard words and hint. It sets the opening, translation, language and phrases; `completed=false`; culture and trap are null.
- A successful `respond` updates the reply, translation and heard words, and clears the hint.
- The AI returns `{reply,translation,goalMet}`. Backend code validates it and controls progress.
- When `goalMet` is first true for an attempt, set `completed=true` and reveal culture and trap. `completed` stays true until another scene starts or reset.
- Add each city-and-scene stamp and passport entry only once, including after replays.
- `hint` shows text without speaking or changing `speechId`.
- `repeat` uses speed 1; `slower` uses 0.75. Both increment `speechId`.
- Openings and new replies increment `speechId` and use speed 1.
- The frontend speaks a non-empty reply once when `speechId` changes, using `replyLang`. A Start Game button enables audio and can play the current reply.
- Any city picker in the frontend is a display choice only. The city in `/state` is authoritative, and the frontend follows it when it changes.

## Reset and errors
- `POST /reset` requires an admin token. The public frontend never receives it.
- Reset returns to the initial state, clearing stamps, passport and history, but preserves `speechId`.
- Failed requests or AI calls leave game state unchanged.

## Changes
Don't rename or add shared fields. Report needed changes so all three workstreams can agree. Each finishes by listing what was built, what was tested and what it needs from the others.

Changelog:
- v2: added `city` (Cities table, `content.json` nesting, `start_scene` argument, `/state.city`, city in stamps and passport). Approved by the project owner.
