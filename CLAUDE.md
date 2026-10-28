# CLAUDE.md — Quiz Rooms

Mobile quiz app for Russian-speaking friends: join rooms by code, question topics, voiced questions, premium mode with "face-only" video.
Full spec: `docs/SPEC.md` — read it before starting any stage.

## Context

- Solo developer on macOS with a physical iPhone. Friends use iPhones.
- Platform priority: **iOS first** → Expo **web** build as a free early-testing fallback (no video) → Android later (same code, build and verify only).
- iOS dev builds run on the developer's iPhone via Xcode with a free Apple ID; TestFlight distribution needs the paid Apple Developer Program (from stage 3).

## Stack

- pnpm workspaces monorepo, TypeScript everywhere (strict).
- `apps/mobile` — React Native + Expo (development build, NOT Expo Go — native modules required), Expo Router, Zustand for state.
- `apps/server` — Node.js 20+, Fastify (HTTP) + Socket.IO (realtime), Prisma + PostgreSQL.
- `packages/shared` — shared types, zod event schemas, game constants. Client and server import the protocol only from here.
- Video (stage 4+): LiveKit (self-hosted or Cloud), `@livekit/react-native`; face detection via Google ML Kit through `react-native-vision-camera` + a face-detection plugin.
- Voice-over: pre-generated mp3 files (script `apps/server/scripts/generate-tts.ts`), served as static files.

## Rules

- Work strictly stage by stage per `docs/SPEC.md` section 9. Don't start the next stage until the current stage's acceptance criteria are met.
- The server is the single source of truth: timers, scoring, correct answers. The client never receives the correct answer before the `reveal` phase.
- Every new Socket.IO event is first defined in `packages/shared/src/events.ts` (type + zod schema), then implemented. The server validates all incoming events with zod.
- Times in events are server time in ms (`Date.now()`); the client adjusts for its estimated clock offset.
- UI strings are in Russian; code identifiers in English.
- Before adding a dependency, check its current version and compatibility with the current Expo SDK.
- Native-only modules (camera, LiveKit, ML Kit, purchases) must be imported behind platform checks (`Platform.OS` or `.native.tsx` / `.web.tsx` files) so the web build keeps working; on web, video is hidden.
- Test on the real iPhone, not only the simulator: audio playback, camera, and timing behave differently.
- Secrets only in `.env` (with `.env.example` committed); never commit secrets.

## Commands

- `pnpm install` — install
- `pnpm dev:server` — server in watch mode
- `pnpm dev:mobile` — Expo dev server (Metro)
- `pnpm ios` — build and install dev build on the connected iPhone (`expo run:ios --device`)
- `pnpm ios:sim` — run in iOS simulator
- `pnpm web` — run the web build in a browser
- `pnpm eas:ios` — cloud build for TestFlight via EAS (from stage 3)
- `pnpm test` — tests (Vitest) in all packages
- `pnpm lint` / `pnpm typecheck`
- `pnpm db:migrate` / `pnpm db:seed` — Prisma migrations and question seeds
- `docker compose up -d` — PostgreSQL (+ LiveKit and coturn from stage 4)

## Definition of done

- `pnpm typecheck`, `pnpm lint`, `pnpm test` pass.
- Game logic has unit tests (room state machine, scoring).
- New features manually checked with at least two clients in the same room (iPhone + simulator or web).
- Server must be reachable from the iPhone on the local network: bind to `0.0.0.0`, client reads server URL from `EXPO_PUBLIC_SERVER_URL`.
