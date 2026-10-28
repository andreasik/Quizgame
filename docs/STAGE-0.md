# Stage 0: scaffold report

Status: **done** (2026-10-23). The dev build runs on the iPhone 17, loads from Metro over Wi-Fi and gets `pong` from the server.

## 1. What was done

### Machine setup

| Tool      | Version | How                                       |
| --------- | ------- | ----------------------------------------- |
| Node.js   | 24 LTS  | `brew install node@24`, linked onto PATH  |
| pnpm      | 12.15   | `npm i -g pnpm`                           |
| CocoaPods | 1.17    | `brew install cocoapods`                  |
| Docker    | 27.5    | already installed, started Docker Desktop |
| Xcode     | 27.1    | already installed, **not selected yet**   |

### Repository

```
package.json            root scripts: dev:server, ios, web, test, lint, typecheck, db:*
pnpm-workspace.yaml     workspaces, nodeLinker: hoisted, allowed build scripts
tsconfig.base.json      strict TypeScript settings shared by server + shared
eslint.base.mjs         ESLint config for server + shared (mobile uses eslint-config-expo)
.prettierrc.json        formatting
docker-compose.yml      PostgreSQL 17
.env.example            Postgres credentials (optional overrides)

packages/shared/        protocol, imported by both client and server
  src/events.ts         system:ping (zod schema + types), error payload
  src/constants.ts      DEFAULT_SERVER_PORT
  src/events.test.ts    3 tests

apps/server/            Fastify + Socket.IO + Prisma
  src/app.ts            GET /health, Socket.IO system:ping → pong (payload validated with zod)
  src/index.ts          listens on 0.0.0.0:3000, prints the LAN URL to use on the phone
  src/config.ts         env parsing (HOST, PORT, NODE_ENV)
  src/app.test.ts       3 tests (pong, invalid payload → error, /health)
  prisma/schema.prisma  Topic, Question (from SPEC section 5)
  prisma/migrations/    init migration (applied to local Postgres)
  .env.example          HOST, PORT, DATABASE_URL

apps/mobile/            Expo SDK 58, dev client, Expo Router
  app.json              name "Quiz Rooms", bundle id com.andreykhokhlov.quizrooms,
                        scheme quizrooms, web output "single", local network permission (RU)
  src/app/index.tsx     "Привет!" screen: connects, sends ping, shows "pong (N мс)"
  src/lib/socket.ts     one shared Socket.IO client, URL from EXPO_PUBLIC_SERVER_URL
  .env.example          EXPO_PUBLIC_SERVER_URL
```

### Decisions to know about

- **Prisma 7.10 (stable).** npm's `latest` tag for Prisma points to an 8.0 release candidate.
- **ESLint 9 and TypeScript 6.0.** The newer major versions aren't supported yet by Expo's lint rules and by Expo itself.
- **`nodeLinker: hoisted`.** Some native libraries planned for video (LiveKit, vision-camera plugins) can break with pnpm's default isolated layout.
- **`packages/shared` has no build step.** Metro, tsx and Vitest read its TypeScript directly.
- **Ping event is named `system:ping`.** A bare `ping` name is risky with Socket.IO.
- **Only WebSocket transport on the client.** Long-polling is unreliable on React Native.
- **App Transport Security: only `NSAllowsLocalNetworking`.** Plain `http://` works on the local network; production will use HTTPS.
- **Template demo code removed.** That includes the screens, components and the unused packages (`@expo/ui`, `expo-image`, `expo-symbols`, …).

### Verified

| Check                                           | Result                                     |
| ----------------------------------------------- | ------------------------------------------ |
| `pnpm typecheck`                                | pass                                       |
| `pnpm lint`                                     | pass                                       |
| `pnpm test`                                     | 6/6 pass                                   |
| `pnpm format:check`                             | pass                                       |
| `npx expo-doctor`                               | 20/20 checks pass                          |
| Postgres + `prisma migrate dev`                 | init migration applied                     |
| Server reachable over LAN (`10.0.135.139:3000`) | `/health` OK, Socket.IO ping → `pong`      |
| Web build in headless Chrome over LAN           | shows "Сервер ответил: pong (1 мс)"        |
| iOS project: prebuild + `pod install`           | OK                                         |
| iOS unsigned device build (`xcodebuild`)        | BUILD SUCCEEDED                            |
| **App on a real iPhone (iPhone 17)**            | **loaded from Metro, connected to server** |

## 2. What could be done next

### Housekeeping left from stage 0

1. Select full Xcode: `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`.
   (During stage 0 I worked around this with `DEVELOPER_DIR`; `pnpm ios` needs it set.)
2. Add `export LANG=en_US.UTF-8` to `~/.zshrc` (CocoaPods fails without it).
3. The free signing profile now exists, so `pnpm ios` works. If it ever fails with
   "No profiles … were found", build once from Xcode (open `apps/mobile/ios/QuizRooms.xcworkspace`, press Run):
   Expo's build command doesn't pass `-allowProvisioningUpdates`.
4. Optional: install an iOS simulator runtime (Xcode → Settings → Components) so `pnpm ios:sim` works. You will need it as a second client in stage 1.
5. Optional: `git init` and a first commit.

### Small improvements (any time)

- **Readable server logs in dev.** Add `pino-pretty`; logs are raw JSON right now.
- **`pnpm db:generate` after migrations.** Prisma 7 no longer generates the client automatically. Add it to `postinstall` once the server uses the database (stage 1).
- **Root `pnpm check` script.** Runs typecheck + lint + test + format:check in one go.
- **CI.** A GitHub Actions workflow running the checks above.
- **`pnpm eas:ios`.** Add in stage 3, together with `eas.json` and the paid Apple Developer account.
- **Mobile unit tests.** No test runner in the app yet; add `jest-expo` or Vitest when there is client logic worth testing (clock offset, stores).

### Stage 1 (next stage, per SPEC section 9)

- Protocol: all events from SPEC section 4 in `packages/shared/src/events.ts`, plus `time:sync` (clock offset).
- Server: in-memory room store, room state machine (lobby → countdown → question → reveal → scoreboard → final), scoring, reconnect within 60 s, host handover, rate limit on `room:join`, nickname validation.
- Seeds: at least 3 topics × 20 Russian questions, fact-checked, in `apps/server/prisma/seed/questions/*.json`.
- Mobile: Zustand store; screens for nickname, create/join, lobby, settings, question, reveal, scoreboard and final.
- Tests: state machine and scoring.

## 3. How to test

### 3.1 Automated checks

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm format:check
```

### 3.2 Server

```sh
docker compose up -d        # Postgres
pnpm dev:server             # note the "LAN URL" line it prints
curl http://<LAN-IP>:3000/health
# → {"ok":true,"serverTime":...}
```

### 3.3 Web client

1. Put the LAN URL into `apps/mobile/.env`: `EXPO_PUBLIC_SERVER_URL=http://<LAN-IP>:3000`.
2. Run `pnpm web` and open the URL it prints.
3. Expected: **"Привет!"** and **"Сервер ответил: pong (N мс)"**. "Пинг ещё раз" updates the time.
4. To test from another device on the same Wi-Fi, open `http://<LAN-IP>:8081` there.

### 3.4 iPhone (the remaining acceptance check)

1. Connect the iPhone by cable and unlock it. Mac and iPhone must be on the same Wi-Fi.
2. First time only:
   - Open `apps/mobile/ios/QuizRooms.xcworkspace` in Xcode.
   - Go to the QuizRooms target → Signing & Capabilities → Team, and choose your Personal Team (Apple ID).
   - If the bundle id is taken, change `ios.bundleIdentifier` in `apps/mobile/app.json`, then run `npx expo prebuild -p ios --clean` in `apps/mobile`.
   - On the iPhone, turn on Settings → Privacy & Security → Developer Mode (requires a restart).
3. Run `pnpm dev:server` in one terminal and `pnpm ios` in another.
4. On the iPhone, the first time:
   - Trust the developer: Settings → General → VPN & Device Management.
   - When the app asks for local network access, tap **Allow**.
5. Expected: **"Привет!"** and **"Сервер ответил: pong (N мс)"**. Stage 0 is then done.

### 3.5 Troubleshooting

| Symptom                                    | Fix                                                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Нет соединения: …" on the phone           | Wrong IP in `apps/mobile/.env` (restart Metro after changing it), server not running, or local network access denied (Settings → Quiz Rooms → Local Network) |
| macOS asks to allow incoming connections   | Allow `node`, or the phone can't reach the server                                                                                                            |
| `pod install` fails with an encoding error | `export LANG=en_US.UTF-8`                                                                                                                                    |
| `xcodebuild requires Xcode`                | `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`                                                                                            |
| App stops opening after ~7 days            | Free Apple ID builds expire; run `pnpm ios` again                                                                                                            |
| Mac's IP changed (different Wi-Fi)         | Update `apps/mobile/.env`, restart `pnpm dev:mobile` / `pnpm ios`                                                                                            |
