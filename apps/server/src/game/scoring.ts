// Scoring rules: docs/SPEC.md section 3.
import {
  MAX_POINTS,
  MIN_CORRECT_POINTS,
  STREAK_BONUS,
  STREAK_BONUS_ENABLED,
  STREAK_THRESHOLD,
  type PlayerStatus,
  type Standing,
} from '@quiz/shared';

export interface ScoreInput {
  correct: boolean;
  /** Time from question start to the answer, server time. */
  elapsedMs: number;
  limitMs: number;
  /** Correct answers in a row before this one. */
  streakBefore: number;
  streakBonusEnabled?: boolean;
}

/** Correct: round(1000 * (1 - 0.5 * t / T)), i.e. 1000 → 500. Wrong or none: 0. */
export function scoreAnswer({
  correct,
  elapsedMs,
  limitMs,
  streakBefore,
  streakBonusEnabled = STREAK_BONUS_ENABLED,
}: ScoreInput): number {
  if (!correct) return 0;
  const t = Math.min(Math.max(elapsedMs, 0), limitMs);
  const base = Math.round(
    MAX_POINTS * (1 - ((MAX_POINTS - MIN_CORRECT_POINTS) / MAX_POINTS) * (t / limitMs)),
  );
  // "3+ correct in a row: +100 per further correct answer".
  const bonus = streakBonusEnabled && streakBefore >= STREAK_THRESHOLD ? STREAK_BONUS : 0;
  return base + bonus;
}

export interface RankablePlayer {
  id: string;
  nickname: string;
  score: number;
  status: PlayerStatus;
  joinedAt: number;
}

/** Sorted by score (desc), ties by who joined first; tied scores share a rank (1, 1, 3). */
export function computeStandings(players: readonly RankablePlayer[]): Standing[] {
  const sorted = [...players].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  const standings: Standing[] = [];
  sorted.forEach((p, i) => {
    const prev = standings[i - 1];
    const rank = prev && prev.score === p.score ? prev.rank : i + 1;
    standings.push({
      playerId: p.id,
      nickname: p.nickname,
      score: p.score,
      rank,
      status: p.status,
    });
  });
  return standings;
}

/** Everyone sharing the top score, as long as it is above zero. */
export function winnerIds(standings: readonly Standing[]): string[] {
  const top = standings[0]?.score ?? 0;
  if (top <= 0) return [];
  return standings.filter((s) => s.score === top).map((s) => s.playerId);
}
