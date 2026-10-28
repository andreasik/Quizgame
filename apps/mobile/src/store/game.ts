// Client game state. The server is the source of truth: this store only mirrors the room
// snapshot (`room:state`) and applies incremental events on top of it.
import { ERROR_MESSAGES, type AckResult, type GameSettings, type RoomSnapshot } from '@quiz/shared';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { syncClock } from '@/lib/clock';
import { socket } from '@/lib/socket';
import { load, remove, save } from '@/lib/storage';

export interface Session {
  roomCode: string;
  playerId: string;
  sessionToken: string;
}

type Connection = 'connecting' | 'connected' | 'offline';

interface GameState {
  connection: Connection;
  nickname: string;
  session: Session | null;
  room: RoomSnapshot | null;
  /** Message to show once (kicked, session expired, …). */
  notice: string | null;

  setNickname(nickname: string): void;
  clearNotice(): void;
  createRoom(nickname: string): Promise<string | null>;
  joinRoom(roomCode: string, nickname: string): Promise<string | null>;
  leaveRoom(): Promise<void>;
  configure(settings: GameSettings): Promise<string | null>;
  startGame(): Promise<string | null>;
  restartGame(): Promise<string | null>;
  /** "Продолжить" during the reveal. */
  continueGame(): Promise<string | null>;
  submitAnswer(optionIndex: number): Promise<string | null>;
  kick(playerId: string): Promise<string | null>;
}

const SESSION_KEY = 'quiz.session';
const NICKNAME_KEY = 'quiz.nickname';
const ACK_TIMEOUT_MS = 5000;

/** Unwraps an ack: `data` on success, otherwise a Russian error message. */
async function request<T extends object>(
  send: () => Promise<AckResult<T>>,
): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await send();
    if (res.ok) return { data: res, error: null };
    return { data: null, error: res.error.message };
  } catch {
    return { data: null, error: 'Сервер не ответил, проверьте соединение' };
  }
}

export const useGame = create<GameState>((set, get) => {
  const setSession = (session: Session | null) => {
    if (session) save(SESSION_KEY, session);
    else remove(SESSION_KEY);
    set({ session });
  };

  const ack = () => socket.timeout(ACK_TIMEOUT_MS);

  return {
    connection: 'connecting',
    nickname: load<string>(NICKNAME_KEY) ?? '',
    session: load<Session>(SESSION_KEY),
    room: null,
    notice: null,

    setNickname(nickname) {
      save(NICKNAME_KEY, nickname);
      set({ nickname });
    },

    clearNotice() {
      set({ notice: null });
    },

    async createRoom(nickname) {
      get().setNickname(nickname.trim());
      const { data, error } = await request(() => ack().emitWithAck('room:create', { nickname }));
      if (data)
        setSession({
          roomCode: data.roomCode,
          playerId: data.playerId,
          sessionToken: data.sessionToken,
        });
      return error;
    },

    async joinRoom(roomCode, nickname) {
      get().setNickname(nickname.trim());
      const { data, error } = await request(() =>
        ack().emitWithAck('room:join', { roomCode, nickname }),
      );
      if (data)
        setSession({
          roomCode: data.roomCode,
          playerId: data.playerId,
          sessionToken: data.sessionToken,
        });
      return error;
    },

    async leaveRoom() {
      setSession(null);
      set({ room: null });
      await request(() => ack().emitWithAck('room:leave', {}));
    },

    async configure(settings) {
      return (await request(() => ack().emitWithAck('game:configure', settings))).error;
    },

    async startGame() {
      return (await request(() => ack().emitWithAck('game:start', {}))).error;
    },

    async restartGame() {
      return (await request(() => ack().emitWithAck('game:restart', {}))).error;
    },

    async continueGame() {
      return (await request(() => ack().emitWithAck('game:continue', {}))).error;
    },

    async submitAnswer(optionIndex) {
      const question = get().room?.question;
      if (!question) return null;
      // Optimistic: lock the choice immediately; the server has the final word.
      updateRoom((r) => ({ ...r, myAnswer: optionIndex }));
      const { error } = await request(() =>
        ack().emitWithAck('answer:submit', { questionId: question.questionId, optionIndex }),
      );
      if (error && error !== ERROR_MESSAGES.ALREADY_ANSWERED)
        updateRoom((r) => (r.myAnswer === optionIndex ? { ...r, myAnswer: null } : r));
      return error;
    },

    async kick(playerId) {
      return (await request(() => ack().emitWithAck('room:kick', { playerId }))).error;
    },
  };
});

function updateRoom(fn: (room: RoomSnapshot) => RoomSnapshot): void {
  const room = useGame.getState().room;
  if (room) useGame.setState({ room: fn(room) });
}

// ---------- Socket wiring (once per app) ----------

let initialized = false;

/** Connects the socket and keeps the store in sync with server events. Safe to call repeatedly. */
export function initGameConnection(): void {
  if (initialized) return;
  initialized = true;

  const store = useGame;

  socket.on('connect', async () => {
    store.setState({ connection: 'connected' });
    await syncClock(socket);
    const session = store.getState().session;
    if (!session) return;
    const { error } = await request(() =>
      socket.timeout(ACK_TIMEOUT_MS).emitWithAck('room:rejoin', {
        roomCode: session.roomCode,
        sessionToken: session.sessionToken,
      }),
    );
    if (error) {
      remove(SESSION_KEY);
      store.setState({ session: null, room: null, notice: error });
    }
  });
  socket.on('disconnect', () => store.setState({ connection: 'offline' }));
  socket.on('connect_error', () => store.setState({ connection: 'offline' }));

  socket.on('error', (err) => {
    if (err.code === 'KICKED') {
      remove(SESSION_KEY);
      store.setState({ session: null, room: null, notice: err.message });
    }
  });

  socket.on('room:state', (room) => store.setState({ room }));
  socket.on('room:playerJoined', ({ player }) =>
    updateRoom((r) => ({
      ...r,
      players: [...r.players.filter((p) => p.id !== player.id), player],
    })),
  );
  socket.on('room:playerUpdated', ({ player }) =>
    updateRoom((r) => ({ ...r, players: r.players.map((p) => (p.id === player.id ? player : p)) })),
  );
  socket.on('room:playerLeft', ({ playerId }) =>
    updateRoom((r) => ({ ...r, players: r.players.filter((p) => p.id !== playerId) })),
  );
  socket.on('room:hostChanged', ({ playerId }) => updateRoom((r) => ({ ...r, hostId: playerId })));
  socket.on('room:settings', ({ settings }) => updateRoom((r) => ({ ...r, settings })));

  socket.on('game:countdown', ({ startsAt }) =>
    updateRoom((r) => ({
      ...r,
      phase: 'countdown',
      countdownEndsAt: startsAt,
      question: null,
      reveal: null,
      myAnswer: null,
      answeredPlayerIds: [],
      readyPlayerIds: [],
      winnerIds: [],
      players: r.players.map((p) => ({ ...p, score: 0 })),
    })),
  );
  socket.on('question:start', (question) =>
    updateRoom((r) => ({
      ...r,
      phase: 'question',
      question,
      reveal: null,
      myAnswer: null,
      answeredPlayerIds: [],
      readyPlayerIds: [],
    })),
  );
  socket.on('answer:received', ({ playerId }) =>
    updateRoom((r) =>
      r.answeredPlayerIds.includes(playerId)
        ? r
        : { ...r, answeredPlayerIds: [...r.answeredPlayerIds, playerId] },
    ),
  );
  socket.on('question:reveal', (reveal) =>
    updateRoom((r) => ({
      ...r,
      phase: 'reveal',
      reveal,
      standings: reveal.standings,
      readyPlayerIds: [],
      players: r.players.map((p) => ({
        ...p,
        score: reveal.standings.find((s) => s.playerId === p.id)?.score ?? p.score,
      })),
    })),
  );
  socket.on('game:ready', ({ playerId }) =>
    updateRoom((r) =>
      r.readyPlayerIds.includes(playerId)
        ? r
        : { ...r, readyPlayerIds: [...r.readyPlayerIds, playerId] },
    ),
  );
  socket.on('game:final', ({ standings, winnerIds }) =>
    updateRoom((r) => ({ ...r, phase: 'final', standings, winnerIds })),
  );

  // iOS suspends the app when the phone locks; reconnect right away on unlock
  // instead of waiting for Socket.IO's backoff.
  AppState.addEventListener('change', (state) => {
    if (state === 'active' && !socket.connected) socket.connect();
  });

  socket.connect();
}
