// Room state machine: docs/SPEC.md sections 2–3.
//   lobby → countdown → question → reveal → question … → reveal → final → lobby
// Reveal lasts until every connected player taps "Продолжить", or CONTINUE_TIMEOUT_MS at most.
// The server is the source of truth for timers, scoring and correct answers.
// Transport-agnostic: the socket layer supplies a RoomTransport.
import { randomUUID } from 'node:crypto';

import {
  ANSWER_GRACE_MS,
  CONTINUE_TIMEOUT_MS,
  COUNTDOWN_MS,
  EMPTY_ROOM_TTL_MS,
  ERROR_MESSAGES,
  MAX_PLAYERS_PER_ROOM,
  QUESTION_LEAD_MS,
  RECONNECT_GRACE_MS,
  type ErrorCode,
  type GameSettings,
  type PlayerStatus,
  type PublicPlayer,
  type QuestionStartPayload,
  type RevealPayload,
  type RoomPhase,
  type RoomSnapshot,
  type ServerToClientEvents,
} from '@quiz/shared';

import { pickQuestions, type GameQuestion, type QuestionSource } from './questions';
import { computeStandings, scoreAnswer, winnerIds } from './scoring';

export class GameError extends Error {
  constructor(readonly code: ErrorCode) {
    super(ERROR_MESSAGES[code]);
  }
}

type EventArgs<E extends keyof ServerToClientEvents> = Parameters<ServerToClientEvents[E]>;

export interface RoomTransport {
  /** Every socket in the room. */
  toRoom<E extends keyof ServerToClientEvents>(event: E, ...args: EventArgs<E>): void;
  toSocket<E extends keyof ServerToClientEvents>(
    socketId: string,
    event: E,
    ...args: EventArgs<E>
  ): void;
  /** Stop delivering room events to this socket (kick, leave). */
  detach(socketId: string): void;
}

interface Player {
  id: string;
  nickname: string;
  sessionToken: string;
  score: number;
  /** Correct answers in a row (streak bonus). */
  streak: number;
  status: PlayerStatus;
  joinedAt: number;
  socketId: string | null;
  graceTimer: NodeJS.Timeout | null;
}

interface Answer {
  optionIndex: number;
  elapsedMs: number;
}

interface CurrentQuestion {
  index: number;
  question: GameQuestion;
  startsAt: number;
  endsAt: number;
  answers: Map<string, Answer>;
  reveal: RevealPayload | null;
  /** Players who tapped "Продолжить" during the reveal. */
  ready: Set<string>;
}

export const DEFAULT_SETTINGS: GameSettings = {
  topicIds: [],
  questionCount: 10,
  answerTimeSec: 15,
  videoEnabled: false,
};

export interface RoomDeps {
  transport: RoomTransport;
  questions: QuestionSource;
  /** Called once the room has been empty for EMPTY_ROOM_TTL_MS. */
  onExpired: () => void;
}

export class Room {
  private readonly players = new Map<string, Player>();
  private hostId = '';
  private phase: RoomPhase = 'lobby';
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private questions: GameQuestion[] = [];
  private current: CurrentQuestion | null = null;
  private countdownEndsAt: number | null = null;
  private starting = false;
  private phaseTimer: NodeJS.Timeout | null = null;
  private emptyTimer: NodeJS.Timeout | null = null;

  constructor(
    readonly code: string,
    private readonly deps: RoomDeps,
  ) {}

  // ---------- Membership ----------

  /** New player. The first one becomes host. */
  join(nickname: string, socketId: string): { playerId: string; sessionToken: string } {
    const present = [...this.players.values()].filter((p) => p.status !== 'left');
    if (present.length >= MAX_PLAYERS_PER_ROOM) throw new GameError('ROOM_FULL');
    const lower = nickname.toLocaleLowerCase('ru');
    if (present.some((p) => p.nickname.toLocaleLowerCase('ru') === lower)) {
      throw new GameError('NICKNAME_TAKEN');
    }

    const player: Player = {
      id: randomUUID(),
      nickname,
      sessionToken: randomUUID(),
      score: 0,
      streak: 0,
      status: 'connected',
      joinedAt: Date.now(),
      socketId,
      graceTimer: null,
    };
    this.players.set(player.id, player);
    if (!this.hostId) this.hostId = player.id;
    this.clearEmptyTimer();

    this.deps.transport.toRoom('room:playerJoined', { player: toPublic(player) });
    this.sendState(player);
    return { playerId: player.id, sessionToken: player.sessionToken };
  }

  /** Same player on a new socket, within the reconnect window. */
  rejoin(sessionToken: string, socketId: string): { playerId: string } {
    const player = [...this.players.values()].find((p) => p.sessionToken === sessionToken);
    if (!player || player.status === 'left') throw new GameError('SESSION_EXPIRED');

    const oldSocket = player.socketId;
    if (oldSocket && oldSocket !== socketId) this.deps.transport.detach(oldSocket);
    clearTimer(player.graceTimer);
    player.graceTimer = null;
    player.socketId = socketId;
    const wasDisconnected = player.status === 'disconnected';
    player.status = 'connected';
    this.clearEmptyTimer();

    if (wasDisconnected)
      this.deps.transport.toRoom('room:playerUpdated', { player: toPublic(player) });
    this.sendState(player);
    return { playerId: player.id };
  }

  /** Socket dropped. The player keeps their seat for RECONNECT_GRACE_MS. */
  disconnect(playerId: string, socketId: string): void {
    const player = this.players.get(playerId);
    // A stale socket (already replaced by rejoin) must not affect the player.
    if (!player || player.socketId !== socketId || player.status !== 'connected') return;

    player.status = 'disconnected';
    player.socketId = null;
    player.graceTimer = setTimeout(() => this.removePlayer(player.id), RECONNECT_GRACE_MS);
    this.deps.transport.toRoom('room:playerUpdated', { player: toPublic(player) });
    this.afterPlayerInactive();
  }

  leave(playerId: string): void {
    if (!this.players.has(playerId)) throw new GameError('NOT_IN_ROOM');
    this.removePlayer(playerId);
  }

  kick(hostId: string, targetId: string): void {
    this.assertHost(hostId);
    const target = this.players.get(targetId);
    if (!target || targetId === hostId) throw new GameError('BAD_REQUEST');
    if (target.socketId) {
      this.deps.transport.toSocket(target.socketId, 'error', {
        code: 'KICKED',
        message: ERROR_MESSAGES.KICKED,
      });
    }
    this.removePlayer(targetId);
  }

  /**
   * In the lobby the player disappears; during a game they stay on the scoreboard as "left".
   * Either way their session can no longer be resumed.
   */
  private removePlayer(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player || player.status === 'left') return;

    clearTimer(player.graceTimer);
    player.graceTimer = null;
    if (player.socketId) this.deps.transport.detach(player.socketId);
    player.socketId = null;

    if (this.phase === 'lobby') {
      this.players.delete(playerId);
      this.deps.transport.toRoom('room:playerLeft', { playerId });
    } else {
      player.status = 'left';
      this.deps.transport.toRoom('room:playerUpdated', { player: toPublic(player) });
    }

    if (playerId === this.hostId) this.handOverHost();
    this.afterPlayerInactive();
  }

  /** Longest-present player becomes host; connected players first. */
  private handOverHost(): void {
    const candidates = [...this.players.values()]
      .filter((p) => p.status !== 'left' && p.id !== this.hostId)
      .sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.joinedAt - b.joinedAt);
    const next = candidates[0];
    if (!next) return;
    this.hostId = next.id;
    this.deps.transport.toRoom('room:hostChanged', { playerId: next.id });
  }

  private afterPlayerInactive(): void {
    if (this.phase === 'question' && this.allActiveAnswered()) this.endQuestion();
    if (this.phase === 'reveal' && this.allActiveReady()) this.advance();
    if (this.connectedPlayers().length === 0 && !this.emptyTimer) {
      this.emptyTimer = setTimeout(() => this.deps.onExpired(), EMPTY_ROOM_TTL_MS);
    }
  }

  private clearEmptyTimer(): void {
    clearTimer(this.emptyTimer);
    this.emptyTimer = null;
  }

  // ---------- Host commands ----------

  configure(playerId: string, settings: GameSettings): void {
    this.assertHost(playerId);
    if (this.phase !== 'lobby') throw new GameError('WRONG_PHASE');
    // Video is premium-only (stage 4+); nobody is premium yet.
    this.settings = { ...settings, topicIds: [...new Set(settings.topicIds)], videoEnabled: false };
    this.deps.transport.toRoom('room:settings', { settings: this.settings });
  }

  async start(playerId: string): Promise<void> {
    this.assertHost(playerId);
    if (this.phase !== 'lobby' || this.starting) throw new GameError('WRONG_PHASE');
    if (this.settings.topicIds.length === 0) throw new GameError('NO_TOPICS');

    this.starting = true;
    let picked: GameQuestion[];
    try {
      const pool = await this.deps.questions.questionsForTopics(this.settings.topicIds);
      picked = pickQuestions(pool, this.settings.questionCount);
    } finally {
      this.starting = false;
    }
    if (picked.length === 0) throw new GameError('NOT_ENOUGH_QUESTIONS');
    // The room may have changed while questions were loading.
    if (this.phase !== 'lobby') throw new GameError('WRONG_PHASE');

    this.questions = picked;
    for (const p of this.players.values()) {
      p.score = 0;
      p.streak = 0;
    }
    this.phase = 'countdown';
    this.countdownEndsAt = Date.now() + COUNTDOWN_MS;
    this.deps.transport.toRoom('game:countdown', { startsAt: this.countdownEndsAt });
    this.sendPrepare(0);
    this.schedule(COUNTDOWN_MS, () => this.startQuestion(0));
  }

  /** "Play again": back to the lobby, scores reset, players who left are dropped. */
  restart(playerId: string): void {
    this.assertHost(playerId);
    if (this.phase !== 'final') throw new GameError('WRONG_PHASE');
    for (const [id, p] of this.players) {
      if (p.status === 'left') this.players.delete(id);
      p.score = 0;
      p.streak = 0;
    }
    this.phase = 'lobby';
    this.questions = [];
    this.current = null;
    this.countdownEndsAt = null;
    this.broadcastState();
  }

  // ---------- Game loop ----------

  private startQuestion(index: number): void {
    const question = this.questions[index];
    if (!question) return this.finish();

    const startsAt = Date.now() + QUESTION_LEAD_MS;
    const endsAt = startsAt + this.settings.answerTimeSec * 1000;
    this.phase = 'question';
    this.countdownEndsAt = null;
    this.current = {
      index,
      question,
      startsAt,
      endsAt,
      answers: new Map(),
      reveal: null,
      ready: new Set(),
    };
    this.deps.transport.toRoom('question:start', this.questionPayload(this.current));
    this.schedule(endsAt + ANSWER_GRACE_MS - Date.now(), () => this.endQuestion());
  }

  submitAnswer(playerId: string, questionId: string, optionIndex: number): void {
    const player = this.players.get(playerId);
    if (!player || player.status === 'left') throw new GameError('NOT_IN_ROOM');
    const cur = this.current;
    if (this.phase !== 'question' || !cur || cur.question.id !== questionId)
      throw new GameError('WRONG_PHASE');
    const now = Date.now();
    if (now > cur.endsAt + ANSWER_GRACE_MS) throw new GameError('WRONG_PHASE');
    if (cur.answers.has(playerId)) throw new GameError('ALREADY_ANSWERED');
    if (optionIndex >= cur.question.options.length) throw new GameError('BAD_REQUEST');

    cur.answers.set(playerId, { optionIndex, elapsedMs: now - cur.startsAt });
    this.deps.transport.toRoom('answer:received', { playerId });
    if (this.allActiveAnswered()) this.endQuestion();
  }

  private endQuestion(): void {
    const cur = this.current;
    if (this.phase !== 'question' || !cur) return;
    this.clearPhaseTimer();

    const limitMs = this.settings.answerTimeSec * 1000;
    const answers: RevealPayload['answers'] = {};
    for (const player of this.players.values()) {
      const answer = cur.answers.get(player.id);
      const correct = answer?.optionIndex === cur.question.correctIndex;
      const points = answer
        ? scoreAnswer({
            correct,
            elapsedMs: answer.elapsedMs,
            limitMs,
            streakBefore: player.streak,
          })
        : 0;
      player.streak = correct ? player.streak + 1 : 0;
      player.score += points;
      if (answer) answers[player.id] = { optionIndex: answer.optionIndex, points };
    }

    cur.reveal = {
      questionId: cur.question.id,
      correctIndex: cur.question.correctIndex,
      answers,
      standings: this.standings(),
      continueBy: Date.now() + CONTINUE_TIMEOUT_MS,
    };
    this.phase = 'reveal';
    this.deps.transport.toRoom('question:reveal', cur.reveal);
    this.sendPrepare(cur.index + 1);
    this.schedule(CONTINUE_TIMEOUT_MS, () => this.advance());
  }

  /** "Продолжить": the next question starts once every connected player is ready. */
  markReady(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player || player.status === 'left') throw new GameError('NOT_IN_ROOM');
    const cur = this.current;
    if (this.phase !== 'reveal' || !cur) throw new GameError('WRONG_PHASE');
    if (cur.ready.has(playerId)) return;

    cur.ready.add(playerId);
    this.deps.transport.toRoom('game:ready', { playerId });
    if (this.allActiveReady()) this.advance();
  }

  /** Reveal → next question, or → final after the last one. */
  private advance(): void {
    const cur = this.current;
    if (this.phase !== 'reveal' || !cur) return;
    this.clearPhaseTimer();
    if (cur.index >= this.questions.length - 1) this.finish();
    else this.startQuestion(cur.index + 1);
  }

  private finish(): void {
    this.clearPhaseTimer();
    this.phase = 'final';
    const standings = this.standings();
    this.deps.transport.toRoom('game:final', { standings, winnerIds: winnerIds(standings) });
  }

  private sendPrepare(index: number): void {
    const q = this.questions[index];
    if (q)
      this.deps.transport.toRoom('question:prepare', { questionId: q.id, audioUrl: q.audioUrl });
  }

  private allActiveAnswered(): boolean {
    const active = this.connectedPlayers();
    return active.length > 0 && active.every((p) => this.current?.answers.has(p.id));
  }

  private allActiveReady(): boolean {
    const active = this.connectedPlayers();
    return active.length > 0 && active.every((p) => this.current?.ready.has(p.id));
  }

  // ---------- Snapshots ----------

  snapshot(forPlayerId: string): RoomSnapshot {
    const cur = this.current;
    const showQuestion = cur && (this.phase === 'question' || this.phase === 'reveal');
    const standings = this.standings();
    return {
      code: this.code,
      me: forPlayerId,
      hostId: this.hostId,
      phase: this.phase,
      players: [...this.players.values()].map(toPublic),
      settings: this.settings,
      countdownEndsAt: this.countdownEndsAt,
      question: showQuestion ? this.questionPayload(cur) : null,
      answeredPlayerIds: showQuestion ? [...cur.answers.keys()] : [],
      myAnswer: showQuestion ? (cur.answers.get(forPlayerId)?.optionIndex ?? null) : null,
      reveal: showQuestion ? cur.reveal : null,
      readyPlayerIds: showQuestion ? [...cur.ready] : [],
      standings,
      winnerIds: this.phase === 'final' ? winnerIds(standings) : [],
    };
  }

  private sendState(player: Player): void {
    if (player.socketId)
      this.deps.transport.toSocket(player.socketId, 'room:state', this.snapshot(player.id));
  }

  private broadcastState(): void {
    for (const p of this.players.values()) this.sendState(p);
  }

  private questionPayload(cur: CurrentQuestion): QuestionStartPayload {
    return {
      questionId: cur.question.id,
      index: cur.index,
      total: this.questions.length,
      text: cur.question.text,
      options: cur.question.options,
      topic: cur.question.topic,
      startsAt: cur.startsAt,
      endsAt: cur.endsAt,
    };
  }

  private standings() {
    return computeStandings([...this.players.values()]);
  }

  // ---------- Helpers ----------

  get playerCount(): number {
    return this.connectedPlayers().length;
  }

  get currentPhase(): RoomPhase {
    return this.phase;
  }

  get currentHostId(): string {
    return this.hostId;
  }

  private connectedPlayers(): Player[] {
    return [...this.players.values()].filter((p) => p.status === 'connected');
  }

  private assertHost(playerId: string): void {
    if (!this.players.has(playerId)) throw new GameError('NOT_IN_ROOM');
    if (playerId !== this.hostId) throw new GameError('NOT_HOST');
  }

  private schedule(delayMs: number, fn: () => void): void {
    this.clearPhaseTimer();
    this.phaseTimer = setTimeout(fn, Math.max(0, delayMs));
  }

  private clearPhaseTimer(): void {
    clearTimer(this.phaseTimer);
    this.phaseTimer = null;
  }

  /** Stop all timers (room deleted / server shutdown). */
  dispose(): void {
    this.clearPhaseTimer();
    this.clearEmptyTimer();
    for (const p of this.players.values()) clearTimer(p.graceTimer);
  }
}

function toPublic(p: Player): PublicPlayer {
  return { id: p.id, nickname: p.nickname, score: p.score, status: p.status, joinedAt: p.joinedAt };
}

function statusRank(status: PlayerStatus): number {
  return status === 'connected' ? 0 : 1;
}

function clearTimer(t: NodeJS.Timeout | null): void {
  if (t) clearTimeout(t);
}
