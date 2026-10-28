// Game constants shared by client and server. See docs/SPEC.md section 3.

export const DEFAULT_SERVER_PORT = 3000;

// ---------- Rooms ----------

/** Room code alphabet: no look-alikes (0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const MAX_PLAYERS_PER_ROOM = 10;

export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 20;

/** A disconnected player can rejoin within this window; after that they are marked as left. */
export const RECONNECT_GRACE_MS = 60_000;
/** A room with no connected players is deleted after this. */
export const EMPTY_ROOM_TTL_MS = 10 * 60_000;

// ---------- Game ----------

export const QUESTION_COUNT_OPTIONS = [5, 10, 15, 20] as const;
export const ANSWER_TIME_OPTIONS_SEC = [10, 15, 20, 30] as const;
export const OPTIONS_PER_QUESTION = 4;

export const COUNTDOWN_MS = 3_000;
/** After the reveal, everyone taps "Продолжить"; the game moves on at the latest after this. */
export const CONTINUE_TIMEOUT_MS = 15_000;
/** `question:start` is sent this far ahead of `startsAt` so all clients start together. */
export const QUESTION_LEAD_MS = 500;
/** Answers arriving this late after `endsAt` (network delay) still count, scored as at the limit. */
export const ANSWER_GRACE_MS = 300;

/** Correct answer: MAX_POINTS if instant, falling linearly to MIN_CORRECT_POINTS at the deadline. */
export const MAX_POINTS = 100;
export const MIN_CORRECT_POINTS = 10;
/** Streak bonus (SPEC section 3): optional, off by default. */
export const STREAK_BONUS_ENABLED = false;
export const STREAK_THRESHOLD = 3;
export const STREAK_BONUS = 10;

// ---------- Clock sync ----------

export const TIME_SYNC_SAMPLES = 5;
