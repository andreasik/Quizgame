// Nickname rules (SPEC section 10): 2–20 chars, basic profanity filter (Russian + English).
// Shared so the client can show the same error the server would return.
import { NICKNAME_MAX_LENGTH, NICKNAME_MIN_LENGTH } from './constants';

// Word stems, matched against a normalized nickname (lowercase, latin look-alikes → cyrillic,
// separators removed). Deliberately short: this is a "don't be obvious" filter, not moderation.
// Avoid stems that are substrings of ordinary names (e.g. "еба" is in "Себастьян").
const BANNED_STEMS_RU = [
  'хуй',
  'хуе',
  'хуё',
  'пизд',
  'ебат',
  'ебан',
  'ёбан',
  'ебал',
  'бляд',
  'блят',
  'сука',
  'мудак',
  'пидор',
  'пидар',
  'залуп',
  'шлюх',
  'дроч',
];
// English words plus common transliterations of Russian ones.
const BANNED_STEMS_EN = [
  'fuck',
  'shit',
  'cunt',
  'bitch',
  'pussy',
  'nigg',
  'whore',
  'slut',
  'pizd',
  'blyat',
  'blyad',
  'suka',
];

const LATIN_TO_CYRILLIC: Record<string, string> = {
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
  '3': 'з',
  '0': 'о',
  '6': 'б',
  '@': 'а',
};

function compact(s: string): string {
  return s.toLowerCase().replace(/[\s._\-*]+/g, '');
}

export function containsProfanity(nickname: string): boolean {
  const lower = compact(nickname);
  if (BANNED_STEMS_EN.some((stem) => lower.includes(stem))) return true;
  const cyr = [...lower]
    .map((ch) => LATIN_TO_CYRILLIC[ch] ?? ch)
    .join('')
    .replace(/ё/g, 'е');
  return BANNED_STEMS_RU.some((stem) => cyr.includes(stem.replace(/ё/g, 'е')));
}

export type NicknameProblem = 'TOO_SHORT' | 'TOO_LONG' | 'PROFANITY';

/** Expects an already trimmed nickname. */
export function checkNickname(nickname: string): NicknameProblem | null {
  const length = [...nickname].length;
  if (length < NICKNAME_MIN_LENGTH) return 'TOO_SHORT';
  if (length > NICKNAME_MAX_LENGTH) return 'TOO_LONG';
  if (containsProfanity(nickname)) return 'PROFANITY';
  return null;
}

export const NICKNAME_PROBLEM_MESSAGES: Record<NicknameProblem, string> = {
  TOO_SHORT: `Ник слишком короткий (минимум ${NICKNAME_MIN_LENGTH} символа)`,
  TOO_LONG: `Ник слишком длинный (максимум ${NICKNAME_MAX_LENGTH} символов)`,
  PROFANITY: 'Выберите другой ник',
};
