# CityQuest Tokyo demo runbook

The demo uses the **live server as it is now** (Tokyo-only v1, mock mode) and the published Lovable site. Mock mode is deterministic: the same words always give the same reply, so every line below has a known result. These lines were checked against the mock judge in Japanese script, romaji and English.

**Be upfront:** in mock mode the character's replies come from a built-in keyword judge, not a live AI model. If judges ask, say "the conversation runs in demo mode; the AI provider plugs in behind the same interface."

## One-time setup

1. **Connect the published site to the server.** The site is currently built without a backend URL, so it shows its own sample data and ignores VoiceOS. Paste this into Lovable, then click **Publish**:
   > Add a `.env` file in the project root containing exactly `VITE_API_URL=https://178-156-255-42.sslip.io` so the published build polls the real backend. Don't change anything else.

   To check it worked, open the site. The map should come from the server, with no mock-only controls.
2. **To use the alternative lines (toilet and tea), the server must be updated.** The live server doesn't have them yet. Updating it also brings in the four-city version, which changes stamps to `{city, scene}`, so **update the frontend first** with the prompt below. Otherwise stamps won't show as stamped on the Passport.
   > The backend `/state` now follows brief v2. It has a `city` field (`tokyo`, `paris`, `nyc` or `mexico`), and the app must show that city and follow it when it changes. `stamps` is now an array of `{city, scene}`, so check stamps by both city and scene. Each passport entry now has a `city` field.

   Then update the server. On the laptop, in `x26Terminal`:
   ```bash
   rsync -av --exclude node_modules --exclude dist --exclude .env backend root@178.156.255.42:/opt/x26Terminal/
   ```
   On the server, in `/opt/x26Terminal/backend`:
   ```bash
   chown -R cityquest:cityquest /opt/x26Terminal && sudo -u cityquest npm ci && sudo -u cityquest npm run build && sudo -u cityquest npm test && systemctl restart cityquest
   ```
   If you skip this, the main script below still works on the current server. Only the toilet and tea lines need the update.
3. **VoiceOS:** make sure CityQuest is connected to `https://178-156-255-42.sslip.io/mcp`.

## Five minutes before

```bash
curl -X POST -H "authorization: Bearer YOUR_ADMIN_TOKEN" https://178-156-255-42.sslip.io/reset
curl -s https://178-156-255-42.sslip.io/state      # should show "scene":"map", "stamps":[]
```
1. Open `https://wayfarer-whisper-passport.lovable.app`, pick **Tokyo**, and click **Start Game**. This unlocks audio.
2. Turn the volume up, and check the browser has a Japanese voice by playing any line once.

## The script

Speak one line, then wait for the reply before the next. The screen updates within about 1.5 s.

### 1. Train station
| You say | Character replies (spoken) | On screen |
|---|---|---|
| "CityQuest, go to the station" | いらっしゃいませ。どうしましたか？ | Station scene and 3 phrases |
| **すみません、渋谷駅はどこですか？** (*Sumimasen, Shibuya eki wa doko desu ka?*) | まっすぐ行って、二つ目の角を右です。 | "Go straight and turn right at the second corner." |
| **わかりました、ありがとうございます** (*Wakarimashita, arigatou gozaimasu*) | どういたしまして。気をつけて！ | **Scene complete**, with the Station stamp |

**Alternative second line**, with a different answer:

| You say | Character replies | On screen |
|---|---|---|
| **トイレはどこですか？** (*Toire wa doko desu ka?*) | トイレはあちらの階段の横です。 | "The toilet is over there, next to the stairs." |

Then **わかりました、ありがとうございます** completes the scene as before. English backup: "Where is the toilet?"

### 2. Restaurant
| You say | Character replies | On screen |
|---|---|---|
| "Go to the restaurant" | いらっしゃいませ。ご注文はお決まりですか？ | Restaurant scene |
| **ラーメンをください** (*Ramen o kudasai*) | かしこまりました。少々お待ちください。 | "Certainly. Please wait a moment." |
| **お会計お願いします** (*Okaikei onegaishimasu*) | はい、お会計は千円です。ありがとうございました。 | **Scene complete**, with the Restaurant stamp |

### 3. Street market
| You say | Character replies | On screen |
|---|---|---|
| "Go to the market" | いらっしゃい！どうぞ見てってください！ | Market scene |
| **これはいくらですか？** (*Kore wa ikura desu ka?*) | これは五百円です。 | "This one is 500 yen." |
| **けっこうです** (*Kekkou desu*) | そうですか。また来てくださいね！ | **Scene complete**, with the Market stamp |

To buy instead of declining, say **これをください** (*Kore o kudasai*). The reply is ありがとうございます！袋に入れますね。

**Alternative second line**, asking about a different item:

| You say | Character replies | On screen |
|---|---|---|
| **このお茶はいくらですか？** (*Kono ocha wa ikura desu ka?*) | このお茶は千二百円です。静岡のお茶ですよ。 | "This tea is 1,200 yen. It's from Shizuoka." |

Then **けっこうです** or **これをください** completes the scene as before. English backup: "How much is this tea?"

### Show-off moments (any time inside a scene)
- **"Give me a hint"**: a hint appears on screen and nothing is spoken.
- **"Say that again"**: the last line is repeated.
- **"Slower please"**: the last line is repeated at 0.75 speed.

Finish by opening the **Passport**. It shows 3 stamps.

## If something goes wrong
| Problem | Do this |
|---|---|
| A Japanese line gets the wrong reply, or the scene doesn't complete | Say the English backup: station "Excuse me, where is Shibuya station?" then "Got it, thank you". Restaurant "Can I have ramen, please?" then "Can I get the bill?". Market "How much is this?" then "No thank you". |
| The restaurant doesn't complete after お会計お願いします | Speech recognition probably wrote it in hiragana, which the old server doesn't recognise (the updated one does). Say **"Can I get the bill?"** |
| The character asks "どこへ行きたいですか？", "ご注文は何にしますか？" or "どれが気になりますか？" | It didn't catch the key word. Say the line again, or use the English backup. |
| No sound | Click **Start Game** again, and check the volume. |
| VoiceOS answers by itself instead of the character | Say "Use CityQuest" and repeat the line. As a last resort, say so openly and run the same calls from the MCP Inspector. |
| You need to restart | Run the reset command above, then click Start Game again. |

## Known limitations visible on screen
- Translations, hints and phrase meanings start with **[PLACEHOLDER]** until the content workstream delivers reviewed Tokyo content.
- Culture and tourist-trap cards don't appear, because they're `null` until sourced content exists.
- Paris, New York and Mexico City aren't in this demo version.
