# Quiz Rooms

Spec: [docs/SPEC.md](docs/SPEC.md). Dev rules: [CLAUDE.md](CLAUDE.md).

## Layout

- `apps/mobile`: Expo (SDK 58) app with a dev client and Expo Router. Targets iOS and web.
- `apps/server`: Fastify + Socket.IO + Prisma.
- `packages/shared`: Socket.IO protocol (zod schemas + types) and game constants.

## One-time setup (macOS)

```sh
brew install node@24 cocoapods && brew link --force node@24
npm i -g pnpm
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer   # use full Xcode, not CLT
export LANG=en_US.UTF-8                                           # CocoaPods needs UTF-8 (add to ~/.zshrc)

pnpm install
cp apps/server/.env.example apps/server/.env
cp apps/mobile/.env.example apps/mobile/.env   # set your Mac's LAN IP
docker compose up -d
pnpm db:migrate
```

## Run

```sh
pnpm dev:server   # prints the LAN URL to put into apps/mobile/.env
pnpm web          # web build in the browser
pnpm ios          # build + install the dev build on the connected iPhone
pnpm ios:sim      # iOS simulator (install a runtime in Xcode → Settings → Components)
```

The first `pnpm ios` on a real iPhone: open `apps/mobile/ios/QuizRooms.xcworkspace` in Xcode,
select the QuizRooms target → Signing & Capabilities → choose your Personal Team. On the iPhone, enable
Developer Mode (Settings → Privacy & Security), then trust the developer profile
(Settings → General → VPN & Device Management). With a free Apple ID the build expires after 7 days.

The app asks for local network access on first launch; allow it, or it can't reach the server.

## Checks

```sh
pnpm typecheck && pnpm lint && pnpm test
```
