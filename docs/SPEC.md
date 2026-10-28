# Spec: Quiz Rooms — mobile quiz for friends

## 1. Overview

Friends create a room, join from their phones with a short code, and play a quiz: questions on chosen topics are read aloud, everyone gets the same timer, points for correctness and speed. In premium rooms players see each other on video, but only their face is shown (circle/mask); everything else is cropped out.

Audience: Russian-speaking, small groups (2–10 people).

Platforms, in priority order:

1. **iOS** — primary target. Developer works solo on macOS with an iPhone; friends use iPhones.
2. **Web** (Expo web, same codebase) — early friend testing via a link without paying Apple; everything except video.
3. **Android** — later, same code; build and verify only.

### Development and distribution

- Development: Expo dev build installed on the developer's iPhone via Xcode (free Apple ID; the build must be reinstalled roughly weekly). iOS simulator for second/third clients.
- Friend testing before stage 4: web build hosted on the server (e.g. `play.<domain>`) **or** TestFlight.
- From stage 4 (video): TestFlight only — requires the paid Apple Developer Program. Builds via EAS Build or locally via Xcode.

## 2. Core flows

1. **Create room.** Player enters a nickname → "Create room" → gets a 6-char code (no look-alike chars: no 0/O, 1/I/L) and an invite link. They become host.
2. **Join room.** Enter code or open link (deep link `quizrooms://room/ABC123`) → nickname → lobby.
3. **Configure game (host).** Choose topics (one or more), question count (5/10/15/20), answer time (10/15/20/30 s), enable video (premium only).
4. **Play.** Question appears and is read aloud → 4 options → timer → reveal: correct answer, who answered what, standings → everyone taps "Продолжить" → next question. A menu (top-right) lets a player leave to the main menu at any time.
5. **Final.** Final standings, winner, "Play again" (same room, host reconfigures).
6. **Reconnect.** On connection loss the player returns to the same room with points kept (within 60 s; otherwise marked as left, but stays on the scoreboard).

## 3. Game mechanics

### Room phases (server-side state machine)

```
lobby → countdown(3s) → question → reveal(until all continue, max 15s) → question … → final → lobby
```

- `question`: lasts `answerTimeSec`, ends early if all active players have answered.
- `reveal`: shows the answer and standings; ends when every connected player has tapped "Продолжить" (`game:continue`), or after 15 s.
- One answer per player, cannot be changed.
- If the host leaves, the longest-present player becomes host.
- Room is deleted after 10 minutes empty.

### Scoring

- Wrong or no answer: 0.
- Correct: `round(100 * (1 - 0.9 * t / T))`, where `t` = answer time since question start (server time), `T` = limit. Range 100 (instant) – 10 (at the deadline).
- Streak (3+ correct in a row): +10 per further correct answer. (Optional, behind a flag.)

### Question/audio sync

- During `reveal` the server sends `question:prepare` with the next question's `audioUrl`; clients preload the mp3.
- `question:start` includes `startsAt` (server time, ~500 ms ahead). Clients start audio and timer at that moment, corrected for clock offset.
- Clock offset: on connect the client sends 5 `time:sync` pings and takes the median.
- Only the question text is voiced; options show on screen immediately (not voiced, to keep pace). Timer starts together with the audio.

## 4. Event protocol (Socket.IO)

All schemas in `packages/shared/src/events.ts`.

Client → server:

| Event                   | Payload                                                              |
| ----------------------- | -------------------------------------------------------------------- |
| `room:create`           | `{ nickname }` → ack `{ roomCode, playerId, sessionToken }`          |
| `room:join`             | `{ roomCode, nickname }` → ack `{ playerId, sessionToken }` or error |
| `room:rejoin`           | `{ roomCode, sessionToken }`                                         |
| `room:leave`            | —                                                                    |
| `game:configure` (host) | `{ topicIds[], questionCount, answerTimeSec, videoEnabled }`         |
| `game:start` (host)     | —                                                                    |
| `answer:submit`         | `{ questionId, optionIndex }`                                        |
| `time:sync`             | `{ clientTime }` → ack `{ serverTime }`                              |
| `room:kick` (host)      | `{ playerId }`                                                       |
| `game:continue`         | — ("Продолжить" during reveal)                                       |
| `game:restart` (host)   | — (final → lobby, "Играть ещё")                                      |

Server → client:

| Event                                   | Payload                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `room:state`                            | full room snapshot (players, phase, settings, scores) — sent on join/rejoin                       |
| `room:playerJoined` / `room:playerLeft` | `{ player }` / `{ playerId }`                                                                     |
| `room:hostChanged`                      | `{ playerId }`                                                                                    |
| `game:countdown`                        | `{ startsAt }`                                                                                    |
| `question:prepare`                      | `{ questionId, audioUrl }`                                                                        |
| `question:start`                        | `{ questionId, index, total, text, options[4], topic, startsAt, endsAt }` — **no correct answer** |
| `answer:received`                       | `{ playerId }` — only that they answered, not which option                                        |
| `question:reveal`                       | `{ correctIndex, answers: {playerId → {optionIndex, points}}, standings[], continueBy }`          |
| `game:ready`                            | `{ playerId }` — that player tapped "Продолжить"                                                  |
| `room:settings` / `room:playerUpdated`  | `{ settings }` / `{ player }`                                                                     |
| `game:final`                            | `{ standings[], winnerIds[] }`                                                                    |
| `error`                                 | `{ code, message }`                                                                               |

## 5. Data model (PostgreSQL / Prisma)

- `Topic`: id, slug, title, emoji, isActive.
- `Question`: id, topicId, text, options (string[4]), correctIndex, difficulty (1–3), audioPath (nullable), source, createdAt.
- `User` (from stage 5): id, deviceId, nickname, createdAt, premiumUntil (nullable).
- `GameResult` (optional): id, roomCode, playedAt, standings (json).

Active room state lives in server process memory (Map). Redis only if multiple server instances are needed; not at start.

Questions: seeds in `apps/server/prisma/seed/questions/*.json`, one file per topic. All question text in Russian. Initial set: 8–10 topics with 30+ questions each (general knowledge, movies, music, geography, history, science, sports, Soviet childhood, memes/internet, food). Questions may be LLM-generated but **each must be manually fact-checked**.

## 6. Voice-over (TTS)

- Script `generate-tts.ts`: iterates questions without `audioPath`, generates mp3 via the chosen TTS provider (adapter interface `synthesize(text): Buffer` so providers are swappable), saves to `storage/audio/{questionId}.mp3`, writes path to DB.
- Candidates: Yandex SpeechKit, ElevenLabs, OpenAI TTS — choose by Russian voice quality and price (compare on 10 questions).
- Serving: Fastify static at first, later S3-compatible storage + CDN.
- Fallback when file missing: `expo-speech` (device TTS).

## 7. Face-only video (premium)

### Architecture

- WebRTC video via SFU — **LiveKit**. Game server issues LiveKit tokens (`video:token`) only to premium-room participants.
- Face detection **on the phone**: Google ML Kit Face Detection via `react-native-vision-camera` (frame processor). No ML on the server.
- TURN (coturn) required for players behind mobile NATs.

### Stage 4a — receiver-side crop (simpler, do first)

- Sender publishes normal low-res video (e.g. 480p, ~15 fps).
- Sender also detects the face (10–15 times/s) and sends the face box (normalized `x, y, w, h`) over a LiveKit data channel.
- Receiver renders the video in a circular container, scaled/offset so only the face fills the circle. Smooth the box (exponential smoothing) to avoid jitter.
- If no face for > 1 s, show an avatar placeholder.
- **Downside:** the full frame is technically transmitted, just not displayed. Fine for fun, not real privacy.

### Stage 4b — sender-side crop (real privacy)

- Camera frames are processed before sending: only the face region goes out (square ~256×256, rest filled or masked).
- Needs native code: custom video source / frame processor for WebRTC on Android (Kotlin) and iOS (Swift), plus an Expo config plugin. Hardest part of the project — only after everything else works.
- Bonus: less bandwidth (small stream).

### Performance

- Detection 10–15 times/s, not every frame; interpolate the box in between.
- Camera: 480p, 15–24 fps; auto-downgrade on weak devices.
- Room grid: up to 10 circles; with >6 players, lower received stream resolution (LiveKit simulcast/adaptive stream).

### Video server

- LiveKit + coturn in Docker on a VPS with good bandwidth. Load is mostly traffic: a 6-player room ≈ 5–10 Mbps through the server.
- Alternative to start: LiveKit Cloud (check current pricing and free tier).

## 8. Monetization (stage 5)

- Premium gives: video rooms, (later) exclusive topics.
- Model: host's premium → whole room gets video (friends don't pay). Monthly subscription or one-off 24h "video party" — decide later.
- **Important:** App Store and Google Play require digital features to be sold via in-app purchases (with commission). RevenueCat simplifies this. Separately figure out how users from target countries can pay.
- Until payments exist, premium is enabled via a DB flag / promo code.

## 9. Stages and acceptance criteria

### Stage 0 — scaffold

- Monorepo, pnpm workspaces, TS strict, ESLint, Prettier, Vitest, docker-compose with PostgreSQL, `.env.example`.
- Expo app configured for dev builds (`expo-dev-client`), iOS bundle id set, web target enabled.
- **Done:** `pnpm dev:server` runs; the app installed on the real iPhone (`pnpm ios`) and the web build (`pnpm web`) both show a "Hello" screen and get `pong` from the server over Socket.IO across the local network.

### Stage 1 — rooms and game, no audio or video

- Screens: start (nickname), create/join, lobby, game settings (host), question, reveal, scoreboard, final.
- Server state machine, scoring, reconnect, host handover.
- Seeds: at least 3 topics × 20 questions.
- **Done:** iPhone + simulator + web browser complete a 10-question game together; reconnect mid-game (e.g. lock the iPhone, unlock) keeps points; unit tests for state machine and scoring.

### Stage 2 — voice-over

- TTS generation script, mp3 serving, preloading, synced start via `startsAt`.
- iOS audio: play even when the silent switch is on (configure `expo-audio` session accordingly). Web: unlock audio with the first user tap (browser autoplay policy).
- **Done:** on iPhone and web, audio and timer start within 300 ms of each other; fallback works when mp3 is missing.

### Stage 3 — polish

- Invite deep links, sound effects, animations, haptics, dark theme, 8–10 topics with checked questions.
- Deploy server + web build to the VPS (needed for friends outside the local network).
- **Done:** friends can play from their iPhones — via the web link, or via TestFlight if the Apple Developer account is set up.

### Stage 4a — video with receiver-side crop

- Prerequisite: paid Apple Developer Program + TestFlight (video is native-only; web clients see avatars).
- LiveKit + coturn in docker-compose, token issuing, ML Kit detection, face boxes via data channel, circular video tiles.
- iOS: camera and microphone usage descriptions in `app.json` (in Russian).
- **Done:** 4 iPhones in a premium room see each other in circles, face stays centered as the head moves, game doesn't lag.

### Stage 4b — sender-side crop (optional)

- Native frame processor for iOS and Android.
- **Done:** network stream contains only the face region (verify by recording the stream on the receiver side).

### Stage 5 — payments and accounts

- RevenueCat, premium tied to user, purchase screen.

### Stage 6 — production

- Monitoring/logs, DB backups, App Store publishing (then Android / Google Play when needed).

## 10. Non-functional requirements

- Game event latency < 200 ms within a region.
- Server handles 100 concurrent rooms on 2 vCPU (without video).
- Security: rate limit on `room:join` (code brute force), validate all events, host commands checked server-side.
- Nicknames: 2–20 chars, basic profanity filter (Russian + English).
- Privacy: video is never recorded or stored; state this in the privacy policy.

## 11. Open questions

- TTS provider and voice.
- Subscription vs one-off purchases; pricing.
- How users from different countries will pay.
- Whether a web version is needed.
- Game modes beyond classic (teams, last-one-standing, picture/music questions).
