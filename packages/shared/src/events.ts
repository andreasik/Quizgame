// Socket.IO protocol: every event is defined here first (zod schema + type),
// then implemented on the server and client. See docs/SPEC.md section 4.
// All times are server time in ms (`Date.now()` on the server).
import { z } from 'zod';

import {
  ANSWER_TIME_OPTIONS_SEC,
  NICKNAME_MAX_LENGTH,
  OPTIONS_PER_QUESTION,
  QUESTION_COUNT_OPTIONS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from './constants';
import { checkNickname, NICKNAME_PROBLEM_MESSAGES } from './nickname';

// ---------- Common ----------

export const ERROR_CODES = [
  'BAD_REQUEST',
  'RATE_LIMITED',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'NICKNAME_INVALID',
  'NICKNAME_TAKEN',
  'SESSION_EXPIRED',
  'NOT_IN_ROOM',
  'NOT_HOST',
  'WRONG_PHASE',
  'NO_TOPICS',
  'NOT_ENOUGH_QUESTIONS',
  'ALREADY_ANSWERED',
  'KICKED',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Russian UI text for each error code; the server sends these as `message`. */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  BAD_REQUEST: 'Некорректный запрос',
  RATE_LIMITED: 'Слишком много попыток, подождите минуту',
  ROOM_NOT_FOUND: 'Комната не найдена',
  ROOM_FULL: 'Комната заполнена',
  NICKNAME_INVALID: 'Недопустимый ник',
  NICKNAME_TAKEN: 'Этот ник уже занят в комнате',
  SESSION_EXPIRED: 'Сессия истекла, войдите заново',
  NOT_IN_ROOM: 'Вы не в комнате',
  NOT_HOST: 'Это может сделать только ведущий',
  WRONG_PHASE: 'Сейчас это сделать нельзя',
  NO_TOPICS: 'Выберите хотя бы одну тему',
  NOT_ENOUGH_QUESTIONS: 'В выбранных темах нет вопросов',
  ALREADY_ANSWERED: 'Вы уже ответили',
  KICKED: 'Ведущий удалил вас из комнаты',
  INTERNAL: 'Ошибка сервера',
};

export const errorPayloadSchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
});
export type ErrorPayload = z.infer<typeof errorPayloadSchema>;

/** Ack shape for client → server requests: `{ ok: true, ...data }` or `{ ok: false, error }`. */
export type AckResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; error: ErrorPayload };

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(ROOM_CODE_LENGTH)
  .refine((code) => [...code].every((ch) => ROOM_CODE_ALPHABET.includes(ch)), 'Invalid room code');

export const nicknameSchema = z
  .string()
  .trim()
  .max(NICKNAME_MAX_LENGTH * 4) // cheap guard before the real check
  .superRefine((nick, ctx) => {
    const problem = checkNickname(nick);
    if (problem) ctx.addIssue({ code: 'custom', message: NICKNAME_PROBLEM_MESSAGES[problem] });
  });

const idSchema = z.string().min(1).max(64);

// ---------- Shared state shapes ----------

export const ROOM_PHASES = ['lobby', 'countdown', 'question', 'reveal', 'final'] as const;
export type RoomPhase = (typeof ROOM_PHASES)[number];

export type PlayerStatus = 'connected' | 'disconnected' | 'left';

export interface PublicPlayer {
  id: string;
  nickname: string;
  score: number;
  status: PlayerStatus;
  /** Server time; the longest-present player becomes host when the host leaves. */
  joinedAt: number;
}

export const gameSettingsSchema = z.object({
  topicIds: z.array(idSchema).max(50),
  questionCount: z.literal(QUESTION_COUNT_OPTIONS),
  answerTimeSec: z.literal(ANSWER_TIME_OPTIONS_SEC),
  videoEnabled: z.boolean(),
});
export type GameSettings = z.infer<typeof gameSettingsSchema>;

export interface TopicInfo {
  id: string;
  slug: string;
  title: string;
  emoji: string;
  questionCount: number;
}

export interface Standing {
  playerId: string;
  nickname: string;
  score: number;
  /** 1-based; tied scores share a rank. */
  rank: number;
  status: PlayerStatus;
}

export interface QuestionStartPayload {
  questionId: string;
  /** 0-based. */
  index: number;
  total: number;
  text: string;
  options: string[];
  topic: { id: string; title: string; emoji: string };
  startsAt: number;
  endsAt: number;
}

export interface RevealPayload {
  questionId: string;
  correctIndex: number;
  answers: Record<string, { optionIndex: number; points: number }>;
  /** Standings after this question. */
  standings: Standing[];
  /** The next question starts when everyone tapped "Продолжить", or at this time at the latest. */
  continueBy: number;
}

/** Full room snapshot, personalised for the recipient (`me`, `myAnswer`). */
export interface RoomSnapshot {
  code: string;
  me: string;
  hostId: string;
  phase: RoomPhase;
  players: PublicPlayer[];
  settings: GameSettings;
  /** Countdown: when the first question starts. */
  countdownEndsAt: number | null;
  /** Current question while in question/reveal. */
  question: QuestionStartPayload | null;
  answeredPlayerIds: string[];
  myAnswer: number | null;
  /** Reveal: players who tapped "Продолжить". */
  readyPlayerIds: string[];
  reveal: RevealPayload | null;
  standings: Standing[];
  winnerIds: string[];
}

// ---------- Client → server ----------

/** Connectivity check (stage 0). Times are ms from `Date.now()`. */
export const pingPayloadSchema = z.object({
  clientTime: z.number().int().nonnegative(),
});
export type PingPayload = z.infer<typeof pingPayloadSchema>;

export const pingAckSchema = z.object({
  message: z.literal('pong'),
  serverTime: z.number().int(),
});
export type PingAck = z.infer<typeof pingAckSchema>;

export const timeSyncPayloadSchema = z.object({ clientTime: z.number().int().nonnegative() });
export type TimeSyncPayload = z.infer<typeof timeSyncPayloadSchema>;
export interface TimeSyncAck {
  clientTime: number;
  serverTime: number;
}

export const roomCreatePayloadSchema = z.object({ nickname: nicknameSchema });
export type RoomCreatePayload = z.input<typeof roomCreatePayloadSchema>;
export type RoomCreateAck = AckResult<{ roomCode: string; playerId: string; sessionToken: string }>;

export const roomJoinPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  nickname: nicknameSchema,
});
export type RoomJoinPayload = z.input<typeof roomJoinPayloadSchema>;
export type RoomJoinAck = AckResult<{ roomCode: string; playerId: string; sessionToken: string }>;

export const roomRejoinPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  sessionToken: z.string().min(1).max(128),
});
export type RoomRejoinPayload = z.input<typeof roomRejoinPayloadSchema>;
export type RoomRejoinAck = AckResult<{ playerId: string }>;

export const emptyPayloadSchema = z.object({}).optional();

export const gameConfigurePayloadSchema = gameSettingsSchema;
export type GameConfigurePayload = GameSettings;

export const answerSubmitPayloadSchema = z.object({
  questionId: idSchema,
  optionIndex: z
    .number()
    .int()
    .min(0)
    .max(OPTIONS_PER_QUESTION - 1),
});
export type AnswerSubmitPayload = z.infer<typeof answerSubmitPayloadSchema>;

export const roomKickPayloadSchema = z.object({ playerId: idSchema });
export type RoomKickPayload = z.infer<typeof roomKickPayloadSchema>;

/** Payload schemas for every client → server event; the server validates against these. */
export const clientEventSchemas = {
  'system:ping': pingPayloadSchema,
  'time:sync': timeSyncPayloadSchema,
  'room:create': roomCreatePayloadSchema,
  'room:join': roomJoinPayloadSchema,
  'room:rejoin': roomRejoinPayloadSchema,
  'room:leave': emptyPayloadSchema,
  'room:kick': roomKickPayloadSchema,
  'game:configure': gameConfigurePayloadSchema,
  'game:start': emptyPayloadSchema,
  /** Host, from `final`: back to the lobby with scores reset ("Play again"). */
  'game:restart': emptyPayloadSchema,
  /** Any player, during reveal: "Продолжить" (ready for the next question). */
  'game:continue': emptyPayloadSchema,
  'answer:submit': answerSubmitPayloadSchema,
} as const;

export type ClientEventName = keyof typeof clientEventSchemas;

type Ack<T extends object = object> = (res: AckResult<T>) => void;

export interface ClientToServerEvents {
  'system:ping': (payload: PingPayload, ack: (res: PingAck) => void) => void;
  'time:sync': (payload: TimeSyncPayload, ack: (res: TimeSyncAck) => void) => void;
  'room:create': (payload: RoomCreatePayload, ack: (res: RoomCreateAck) => void) => void;
  'room:join': (payload: RoomJoinPayload, ack: (res: RoomJoinAck) => void) => void;
  'room:rejoin': (payload: RoomRejoinPayload, ack: (res: RoomRejoinAck) => void) => void;
  'room:leave': (payload: Record<string, never>, ack: Ack) => void;
  'room:kick': (payload: RoomKickPayload, ack: Ack) => void;
  'game:configure': (payload: GameConfigurePayload, ack: Ack) => void;
  'game:start': (payload: Record<string, never>, ack: Ack) => void;
  'game:restart': (payload: Record<string, never>, ack: Ack) => void;
  'game:continue': (payload: Record<string, never>, ack: Ack) => void;
  'answer:submit': (payload: AnswerSubmitPayload, ack: Ack) => void;
}

// ---------- Server → client ----------

export interface ServerToClientEvents {
  error: (payload: ErrorPayload) => void;
  /** Sent on join/rejoin and when the game resets to the lobby. */
  'room:state': (payload: RoomSnapshot) => void;
  'room:playerJoined': (payload: { player: PublicPlayer }) => void;
  /** Status change: disconnected, reconnected, or left mid-game (stays on the scoreboard). */
  'room:playerUpdated': (payload: { player: PublicPlayer }) => void;
  /** Player removed from the room entirely (left or kicked in the lobby). */
  'room:playerLeft': (payload: { playerId: string }) => void;
  'room:hostChanged': (payload: { playerId: string }) => void;
  'room:settings': (payload: { settings: GameSettings }) => void;
  'game:countdown': (payload: { startsAt: number }) => void;
  /** Next question's audio, for preloading (stage 2; `audioUrl` is null until then). */
  'question:prepare': (payload: { questionId: string; audioUrl: string | null }) => void;
  'question:start': (payload: QuestionStartPayload) => void;
  'answer:received': (payload: { playerId: string }) => void;
  'question:reveal': (payload: RevealPayload) => void;
  /** A player tapped "Продолжить" during the reveal. */
  'game:ready': (payload: { playerId: string }) => void;
  'game:final': (payload: { standings: Standing[]; winnerIds: string[] }) => void;
}
