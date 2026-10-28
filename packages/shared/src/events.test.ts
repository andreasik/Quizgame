import { describe, expect, it } from 'vitest';

import { clientEventSchemas, nicknameSchema, pingAckSchema, roomCodeSchema } from './events';
import { checkNickname } from './nickname';

describe('system:ping', () => {
  it('accepts a valid payload', () => {
    expect(clientEventSchemas['system:ping'].parse({ clientTime: 1_700_000_000_000 })).toEqual({
      clientTime: 1_700_000_000_000,
    });
  });

  it('rejects invalid payloads', () => {
    expect(clientEventSchemas['system:ping'].safeParse({}).success).toBe(false);
    expect(clientEventSchemas['system:ping'].safeParse({ clientTime: 'now' }).success).toBe(false);
    expect(clientEventSchemas['system:ping'].safeParse({ clientTime: -1 }).success).toBe(false);
  });

  it('ack must say pong', () => {
    expect(pingAckSchema.safeParse({ message: 'pong', serverTime: 1 }).success).toBe(true);
    expect(pingAckSchema.safeParse({ message: 'ping', serverTime: 1 }).success).toBe(false);
  });
});

describe('room codes', () => {
  it('normalizes case and whitespace', () => {
    expect(roomCodeSchema.parse(' abc234 ')).toBe('ABC234');
  });

  it('rejects look-alike characters and wrong length', () => {
    expect(roomCodeSchema.safeParse('ABC10O').success).toBe(false);
    expect(roomCodeSchema.safeParse('ABCDEL').success).toBe(false);
    expect(roomCodeSchema.safeParse('ABC23').success).toBe(false);
  });
});

describe('nicknames', () => {
  it('trims and enforces 2–20 chars', () => {
    expect(nicknameSchema.parse('  Маша ')).toBe('Маша');
    expect(nicknameSchema.safeParse('A').success).toBe(false);
    expect(nicknameSchema.safeParse('x'.repeat(21)).success).toBe(false);
    expect(checkNickname('x'.repeat(20))).toBeNull();
  });

  it('filters obvious profanity, including latin look-alikes', () => {
    expect(checkNickname('Сука')).toBe('PROFANITY');
    expect(checkNickname('cyka')).toBe('PROFANITY');
    expect(checkNickname('F.u.c.k')).toBe('PROFANITY');
    expect(checkNickname('Себастьян')).toBeNull();
    expect(checkNickname('Оксана')).toBeNull();
  });
});

describe('game:configure', () => {
  const valid = { topicIds: ['t1'], questionCount: 10, answerTimeSec: 15, videoEnabled: false };

  it('accepts allowed values only', () => {
    expect(clientEventSchemas['game:configure'].safeParse(valid).success).toBe(true);
    expect(
      clientEventSchemas['game:configure'].safeParse({ ...valid, questionCount: 7 }).success,
    ).toBe(false);
    expect(
      clientEventSchemas['game:configure'].safeParse({ ...valid, answerTimeSec: 60 }).success,
    ).toBe(false);
  });
});
