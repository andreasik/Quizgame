# Stage 1: rooms and game (no audio or video)

Status: **code done, automated checks pass** (2026-10-28). Remaining: the manual acceptance run on
iPhone + simulator + web (section 3), and a fact-check of the seed questions.

## 1. What was done

### Protocol (`packages/shared`)

- `events.ts`: every event from SPEC section 4, plus zod schemas for all client → server payloads.
  Requests answer through an ack: `{ ok: true, ... }` or `{ ok: false, error: { code, message } }`.
- Error codes come with Russian messages (`ERROR_MESSAGES`). The server sends them and the client shows them as is.
- `nickname.ts`: 2–20 chars plus a small profanity filter (Russian, English and latin look-alikes). It's shared so the client could pre-check.
- `constants.ts`: phase durations, room code alphabet, reconnect and empty-room timeouts, scoring constants.

Events added beyond SPEC section 4 (all defined in `events.ts`):

| Event                | Why                                                                       |
| -------------------- | ------------------------------------------------------------------------- |
| `game:restart`       | host's "Играть ещё": final → lobby, scores reset                          |
| `room:settings`      | everyone sees the host's settings change live                             |
| `room:playerUpdated` | player went offline / came back / left mid-game (stays on the scoreboard) |
| `room:playerLeft`    | now means "removed entirely" (left or kicked while in the lobby)          |
| `HTTP GET /topics`   | topic list for the settings screen (not a socket event)                   |

### Server (`apps/server`)

```
src/game/room.ts         Room state machine (transport-agnostic, unit-tested with fake timers)
src/game/scoring.ts      scoring formula, standings with shared ranks, winners
src/game/questions.ts    QuestionSource interface, balanced picking across topics, option shuffling
src/game/roomStore.ts    in-memory rooms, code generation
src/db.ts                Prisma client + PrismaQuestionSource
src/app.ts               Socket.IO handlers: zod validation, acks, rate limits
src/rateLimit.ts         per-IP fixed window: join/rejoin 20/min, create 10/min
prisma/seed.ts           idempotent seeding from prisma/seed/questions/*.json
scripts/simulate-game.ts 3 bots play a full game against a running server (see 3.1)
```

Behaviour worth knowing:

- **Phases:** lobby → countdown (3 s) → question → reveal (5 s) → scoreboard (5 s) → … After the last question it goes reveal → final, with no scoreboard in between because the final shows it anyway.
- **Fairness:** `question:start` goes out 500 ms before `startsAt`. Options are disabled until `startsAt`, and score is measured from `startsAt` by the server clock. Answers up to 300 ms after `endsAt` still count (network delay) and are scored as if given at the limit.
- **Early end:** a question ends as soon as every _connected_ player has answered. Disconnected players don't block it.
- **Reconnect:** a dropped player keeps their seat for 60 s. Rejoining sends a full personalised `room:state`, including the current question and your answer, never the correct answer before reveal. After 60 s the player is marked "left": they stay on the scoreboard but can't rejoin.
- **Host handover:** happens when the host _leaves_ (explicitly or after 60 s offline), not on a short disconnect. The longest-present player gets it, connected players first.
- **Leaving:** in the lobby the player is removed; during a game they stay on the scoreboard as "left". "Играть ещё" drops left players.
- Options are shuffled per game, so seed files always list the correct answer first.
- Video is forced off in settings (premium comes in stage 4/5).
- Late joiners can join mid-game and play from the next question.

### Seeds

`apps/server/prisma/seed/questions/{general,geography,science}.json` hold 3 topics × 20 questions.
Question ids are stable (`geography-001`), so stage 2 audio files can be keyed by them.
`pnpm db:seed` upserts and can be re-run safely; questions removed from a file are deleted.

### Mobile (`apps/mobile`)

```
src/store/game.ts            Zustand store: mirrors room:state, applies events, AppState reconnect
src/lib/clock.ts             time:sync ×5, median offset; serverNow()
src/lib/storage.ts           nickname + session (web: localStorage, survives refresh; native: memory)
src/app/index.tsx            start: nickname, create room, join by code
src/app/room/[code].tsx      room: picks the phase view; join form if opened without a session
src/components/Lobby.tsx     code, players (host can remove), settings, start
src/components/GameSettingsPanel.tsx   topics / count / time (host edits, others read-only)
src/components/Countdown.tsx, QuestionView.tsx (question + reveal), Scoreboard.tsx, Final.tsx
```

New dependency: `zustand` 5.0.15, pinned exactly because 5.0.16 was less than two weeks old.
Its only hard peer dependency is `react >= 18`.

Other: the server's `postinstall` now runs `prisma generate`.

### Verified

| Check                                                                            | Result                                     |
| -------------------------------------------------------------------------------- | ------------------------------------------ |
| `pnpm typecheck` / `pnpm lint` / `pnpm format:check`                             | pass                                       |
| `pnpm test`                                                                      | 50 pass (shared 8, server 42)              |
| State machine tests (`room.test.ts`)                                             | full game, timeouts, reconnect, host, kick |
| Seed into local Postgres, run twice                                              | 3 × 20, idempotent                         |
| `simulate` over LAN (`192.168.0.102`): 3 bots, 10 questions, a drop/rejoin on Q3 | completed, points kept, no answer leak     |
| Web export + headless Chrome                                                     | start screen renders and connects          |
| **iPhone + simulator + web, by hand**                                            | **not done yet, see 3.2**                  |

## 2. What could be done next

- **Fact-check the 60 questions** (SPEC requires it). They were drafted by Claude and are deliberately "textbook" facts, but they still need a human pass.
- Native session persistence (AsyncStorage) so a killed app can rejoin. Today, lock/unlock works because JS stays alive; force-quitting loses the session.
- A mobile test runner for the store/clock logic (still none in the app).

## 3. How to test

### 3.1 Automated

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm format:check
docker compose up -d && pnpm db:seed && pnpm dev:server
pnpm --filter @quiz/server simulate http://<LAN-IP>:3000 10    # ~2 min, prints OK
```

To fill a room with bots while testing alone, create a room on the phone, then run
`JOIN=<CODE> pnpm --filter @quiz/server simulate http://<LAN-IP>:3000` and start the game from the phone.

### 3.2 Acceptance (SPEC: iPhone + simulator + web, 10 questions)

1. Check the Mac's LAN IP (printed by `pnpm dev:server`) matches `apps/mobile/.env`. Restart Metro after changing it.
2. `pnpm dev:server`, then `pnpm ios` (iPhone), `pnpm ios:sim` and `pnpm web`.
3. iPhone: enter a nickname → "Создать комнату". Simulator and web: enter the code → "Войти в комнату".
4. Host: pick topics, 10 questions → "Начать игру". Play a few questions.
5. Mid-question, lock the iPhone for ~10 s and unlock. Expected: an "offline" banner briefly, then the app is back in the same phase with points intact. The others see the player greyed out meanwhile, and the question doesn't wait for them.
6. Finish all 10. Expected: final screen with winner. Host "Играть ещё" → everyone back in the lobby.
7. Optional: refresh the web tab mid-game (it should rejoin), and have the host leave (another player becomes host).
