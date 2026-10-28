// End-to-end smoke test against a running server (real timers, real DB questions):
// three bots play a full game; one drops mid-game and rejoins, keeping its points.
//
//   pnpm --filter @quiz/server simulate [serverUrl] [questionCount]
//
// Also handy as extra players: pass JOIN=<roomCode> to have bots join an existing room
// (the host on your phone starts the game) instead of creating one.
import type {
  ClientToServerEvents,
  QuestionStartPayload,
  ServerToClientEvents,
  TopicInfo,
} from '@quiz/shared';
import { io, type Socket } from 'socket.io-client';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const url = process.argv[2] ?? 'http://localhost:3000';
const questionCount = Number(process.argv[3] ?? 10) as 5 | 10 | 15 | 20;
const joinCode = process.env.JOIN;

function connect(): Promise<Client> {
  const c: Client = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  return new Promise((resolve, reject) => {
    c.once('connect', () => resolve(c));
    c.once('connect_error', reject);
  });
}

function check(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(`FAILED: ${message}`);
}

interface Bot {
  name: string;
  socket: Client;
  playerId: string;
  sessionToken: string;
}

/** A bot's request can fail if it disconnects meanwhile (the planned drop); that's fine. */
const ignore = () => {};

/**
 * Each bot answers after a random delay (it can't know the right option, so it guesses),
 * then taps "Продолжить" a moment after the reveal.
 */
function autoPlay(bot: Bot) {
  bot.socket.on('question:start', (q: QuestionStartPayload) => {
    const delay = Math.max(0, q.startsAt - Date.now()) + 300 + Math.random() * 1500;
    setTimeout(() => {
      bot.socket
        .emitWithAck('answer:submit', {
          questionId: q.questionId,
          optionIndex: Math.floor(Math.random() * 4),
        })
        .catch(ignore);
    }, delay);
  });
  bot.socket.on('question:reveal', () => {
    setTimeout(
      () => bot.socket.emitWithAck('game:continue', {}).catch(ignore),
      500 + Math.random() * 1500,
    );
  });
}

async function main() {
  const res = await fetch(`${url}/topics`);
  const { topics } = (await res.json()) as { topics: TopicInfo[] };
  check(topics.length >= 3, `expected ≥3 topics, got ${topics.length}`);
  console.log(
    `Topics: ${topics.map((t) => `${t.emoji} ${t.title} (${t.questionCount})`).join(', ')}`,
  );

  const names = ['Бот Аня', 'Бот Боря', 'Бот Вова'];
  const bots: Bot[] = [];
  let roomCode = joinCode ?? '';

  for (const name of names) {
    const socket = await connect();
    const ack = roomCode
      ? await socket.emitWithAck('room:join', { roomCode, nickname: name })
      : await socket.emitWithAck('room:create', { nickname: name });
    check(ack.ok, `${name} join: ${!ack.ok && ack.error.message}`);
    roomCode = ack.roomCode;
    bots.push({ name, socket, playerId: ack.playerId, sessionToken: ack.sessionToken });
  }
  console.log(`Room ${roomCode}: ${bots.map((b) => b.name).join(', ')}`);
  bots.forEach(autoPlay);

  const host = bots[0]!;
  const final = new Promise<Parameters<ServerToClientEvents['game:final']>[0]>((resolve) =>
    host.socket.once('game:final', resolve),
  );

  if (!joinCode) {
    const configured = await host.socket.emitWithAck('game:configure', {
      topicIds: topics.map((t) => t.id),
      questionCount,
      answerTimeSec: 10,
      videoEnabled: false,
    });
    check(configured.ok, 'configure');
    const started = await host.socket.emitWithAck('game:start', {});
    check(started.ok, `start: ${!started.ok && started.error.message}`);
  }

  let leakedAnswer = false;
  host.socket.on('question:start', (q) => {
    if ('correctIndex' in q) leakedAnswer = true;
    console.log(`  Q${q.index + 1}/${q.total} [${q.topic.title}] ${q.text}`);
  });
  host.socket.on('question:reveal', ({ standings }) => {
    console.log(`    ${standings.map((s) => `${s.nickname}: ${s.score}`).join(' · ')}`);
  });

  // Bot 3 drops during question 3 and rejoins 3 s later on a new socket.
  const dropper = bots[2]!;
  await new Promise<void>((resolve) => {
    host.socket.on('question:start', (q) => {
      if (q.index === 2) resolve();
    });
  });
  dropper.socket.disconnect();
  console.log(`  ${dropper.name} disconnected`);
  await new Promise((r) => setTimeout(r, 3000));
  const socket = await connect();
  const state = new Promise<Parameters<ServerToClientEvents['room:state']>[0]>((resolve) =>
    socket.once('room:state', resolve),
  );
  const rejoined = await socket.emitWithAck('room:rejoin', {
    roomCode,
    sessionToken: dropper.sessionToken,
  });
  check(rejoined.ok, 'rejoin');
  const snap = await state;
  const me = snap.players.find((p) => p.id === dropper.playerId);
  check(me?.status === 'connected', 'rejoined player is connected');
  const scoreBeforeDrop = me.score;
  console.log(`  ${dropper.name} rejoined in phase "${snap.phase}" with ${me.score} points`);
  dropper.socket = socket;
  autoPlay(dropper);

  const result = await final;
  console.log('Final:');
  for (const s of result.standings) console.log(`  ${s.rank}. ${s.nickname}: ${s.score}`);
  const dropperFinal = result.standings.find((s) => s.playerId === dropper.playerId);
  check(!leakedAnswer, 'question:start never includes correctIndex');
  check(dropperFinal && dropperFinal.score >= scoreBeforeDrop, 'points kept after reconnect');
  check(
    bots.every((b) => result.standings.some((s) => s.playerId === b.playerId)),
    'every bot is on the final scoreboard',
  );
  console.log('OK');

  for (const b of bots) b.socket.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
