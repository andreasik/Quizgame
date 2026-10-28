import { describe, expect, it } from 'vitest';

import { makeQuestions } from '../test/fixtures';
import { pickQuestions, shuffleOptions } from './questions';

describe('pickQuestions', () => {
  const pool = [...makeQuestions('geo', 10), ...makeQuestions('sci', 3)];

  it('returns the requested count without duplicates', () => {
    const picked = pickQuestions(pool, 10);
    expect(picked).toHaveLength(10);
    expect(new Set(picked.map((q) => q.id)).size).toBe(10);
  });

  it('balances topics while both have questions', () => {
    const picked = pickQuestions(pool, 6);
    expect(picked.filter((q) => q.topic.id === 'sci')).toHaveLength(3);
  });

  it('returns what exists when the pool is smaller than the count', () => {
    expect(pickQuestions(makeQuestions('sci', 3), 10)).toHaveLength(3);
    expect(pickQuestions([], 10)).toEqual([]);
  });
});

describe('shuffleOptions', () => {
  it('keeps correctIndex pointing at the same option', () => {
    const q = makeQuestions('geo', 1)[0]!;
    for (let i = 0; i < 20; i++) {
      const s = shuffleOptions(q);
      expect([...s.options].sort()).toEqual(['A', 'B', 'C', 'D']);
      expect(s.options[s.correctIndex]).toBe('A');
    }
  });
});
