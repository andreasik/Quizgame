import { describe, expect, it } from 'vitest';

import { computeStandings, scoreAnswer, winnerIds } from './scoring';

const T = 15_000;

describe('scoreAnswer', () => {
  it('gives 0 for a wrong answer', () => {
    expect(scoreAnswer({ correct: false, elapsedMs: 0, limitMs: T, streakBefore: 0 })).toBe(0);
  });

  it('gives 100 for an instant answer and 10 at the limit', () => {
    expect(scoreAnswer({ correct: true, elapsedMs: 0, limitMs: T, streakBefore: 0 })).toBe(100);
    expect(scoreAnswer({ correct: true, elapsedMs: T, limitMs: T, streakBefore: 0 })).toBe(10);
  });

  it('is linear in between and rounded', () => {
    expect(scoreAnswer({ correct: true, elapsedMs: T / 2, limitMs: T, streakBefore: 0 })).toBe(55);
    // 100 * (1 - 0.9 * 1234 / 15000) = 92.596…
    expect(scoreAnswer({ correct: true, elapsedMs: 1234, limitMs: T, streakBefore: 0 })).toBe(93);
  });

  it('clamps early and late answers to the 10–100 range', () => {
    expect(scoreAnswer({ correct: true, elapsedMs: -200, limitMs: T, streakBefore: 0 })).toBe(100);
    expect(scoreAnswer({ correct: true, elapsedMs: T + 300, limitMs: T, streakBefore: 0 })).toBe(
      10,
    );
  });

  it('adds the streak bonus only when enabled and after 3 correct in a row', () => {
    const base = { correct: true, elapsedMs: 0, limitMs: T };
    expect(scoreAnswer({ ...base, streakBefore: 3 })).toBe(100);
    expect(scoreAnswer({ ...base, streakBefore: 2, streakBonusEnabled: true })).toBe(100);
    expect(scoreAnswer({ ...base, streakBefore: 3, streakBonusEnabled: true })).toBe(110);
    expect(
      scoreAnswer({ ...base, correct: false, streakBefore: 5, streakBonusEnabled: true }),
    ).toBe(0);
  });
});

describe('standings', () => {
  const p = (id: string, score: number, joinedAt: number) =>
    ({ id, nickname: id, score, status: 'connected', joinedAt }) as const;

  it('sorts by score, shares ranks on ties, breaks ties by join order', () => {
    const s = computeStandings([p('a', 500, 1), p('b', 900, 2), p('c', 900, 0), p('d', 100, 3)]);
    expect(s.map((x) => [x.playerId, x.rank])).toEqual([
      ['c', 1],
      ['b', 1],
      ['a', 3],
      ['d', 4],
    ]);
    expect(winnerIds(s)).toEqual(['c', 'b']);
  });

  it('has no winner when nobody scored', () => {
    expect(winnerIds(computeStandings([p('a', 0, 1), p('b', 0, 2)]))).toEqual([]);
  });
});
