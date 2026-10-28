import {
  CONTINUE_TIMEOUT_MS,
  COUNTDOWN_MS,
  EMPTY_ROOM_TTL_MS,
  QUESTION_LEAD_MS,
  RECONNECT_GRACE_MS,
  type QuestionStartPayload,
  type ServerToClientEvents,
} from '@quiz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeSource } from '../test/fixtures';
import { Room, type RoomTransport } from './room';

type Sent = { to: string; event: keyof ServerToClientEvents; payload: unknown };

function setup() {
  const sent: Sent[] = [];
  const detached: string[] = [];
  const transport: RoomTransport = {
    toRoom: (event, ...args) => sent.push({ to: 'room', event, payload: args[0] }),
    toSocket: (to, event, ...args) => sent.push({ to, event, payload: args[0] }),
    detach: (socketId) => detached.push(socketId),
  };
  const onExpired = vi.fn();
  const room = new Room('ABC234', { transport, questions: makeSource(), onExpired });
  const last = <E extends keyof ServerToClientEvents>(event: E) =>
    sent.findLast((s) => s.event === event)?.payload as
      Parameters<ServerToClientEvents[E]>[0] | undefined;
  const count = (event: keyof ServerToClientEvents) => sent.filter((s) => s.event === event).length;
  return { room, sent, detached, onExpired, last, count };
}

/** Host + one guest, settings for a short game. */
function twoPlayers(questionCount: 5 | 10 = 5) {
  const ctx = setup();
  const host = ctx.room.join('Аня', 's-host');
  const guest = ctx.room.join('Боря', 's-guest');
  ctx.room.configure(host.playerId, {
    topicIds: ['geo'],
    questionCount,
    answerTimeSec: 10,
    videoEnabled: false,
  });
  return { ...ctx, host, guest };
}

/** Advances from "question:start sent" to the moment answers open. */
function toQuestionStart() {
  vi.advanceTimersByTime(QUESTION_LEAD_MS);
}

function correctIndexOf(q: QuestionStartPayload) {
  return q.options.indexOf('A');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('membership', () => {
  it('first player becomes host and receives a snapshot', () => {
    const { room, sent } = setup();
    const { playerId } = room.join('Аня', 's1');
    expect(room.currentHostId).toBe(playerId);
    const state = sent.find((s) => s.event === 'room:state');
    expect(state).toMatchObject({
      to: 's1',
      payload: { code: 'ABC234', me: playerId, hostId: playerId, phase: 'lobby' },
    });
  });

  it('rejects duplicate nicknames case-insensitively', () => {
    const { room } = setup();
    room.join('Аня', 's1');
    expect(() => room.join('аня', 's2')).toThrow(
      expect.objectContaining({ code: 'NICKNAME_TAKEN' }),
    );
  });

  it('rejects the 11th player', () => {
    const { room } = setup();
    for (let i = 0; i < 10; i++) room.join(`Игрок${i}`, `s${i}`);
    expect(() => room.join('Лишний', 's10')).toThrow(
      expect.objectContaining({ code: 'ROOM_FULL' }),
    );
  });

  it('removes a player who leaves the lobby and hands host to the longest-present player', () => {
    const { room, host, guest, last } = twoPlayers();
    room.join('Вова', 's3');
    room.leave(host.playerId);
    expect(last('room:playerLeft')).toEqual({ playerId: host.playerId });
    expect(last('room:hostChanged')).toEqual({ playerId: guest.playerId });
    expect(room.snapshot(guest.playerId).players).toHaveLength(2);
  });

  it('prefers a connected player over a disconnected one for host', () => {
    const { room, host, guest } = twoPlayers();
    const third = room.join('Вова', 's3');
    room.disconnect(guest.playerId, 's-guest');
    room.leave(host.playerId);
    expect(room.currentHostId).toBe(third.playerId);
  });

  it('host can kick; the kicked socket gets KICKED and is detached', () => {
    const { room, host, guest, sent, detached } = twoPlayers();
    room.kick(host.playerId, guest.playerId);
    expect(sent).toContainEqual({
      to: 's-guest',
      event: 'error',
      payload: expect.objectContaining({ code: 'KICKED' }),
    });
    expect(detached).toContain('s-guest');
    expect(() => room.rejoin(guest.sessionToken, 's-x')).toThrow(
      expect.objectContaining({ code: 'SESSION_EXPIRED' }),
    );
  });

  it('only the host can kick', () => {
    const { room, host, guest } = twoPlayers();
    expect(() => room.kick(guest.playerId, host.playerId)).toThrow(
      expect.objectContaining({ code: 'NOT_HOST' }),
    );
  });
});

describe('host commands', () => {
  it('only the host can configure and start', async () => {
    const { room, guest } = twoPlayers();
    expect(() =>
      room.configure(guest.playerId, {
        topicIds: ['sci'],
        questionCount: 5,
        answerTimeSec: 10,
        videoEnabled: false,
      }),
    ).toThrow(expect.objectContaining({ code: 'NOT_HOST' }));
    await expect(room.start(guest.playerId)).rejects.toMatchObject({ code: 'NOT_HOST' });
  });

  it('needs at least one topic with questions', async () => {
    const { room } = setup();
    const { playerId } = room.join('Аня', 's1');
    await expect(room.start(playerId)).rejects.toMatchObject({ code: 'NO_TOPICS' });
    room.configure(playerId, {
      topicIds: ['nope'],
      questionCount: 5,
      answerTimeSec: 10,
      videoEnabled: false,
    });
    await expect(room.start(playerId)).rejects.toMatchObject({ code: 'NOT_ENOUGH_QUESTIONS' });
    expect(room.currentPhase).toBe('lobby');
  });

  it('forces video off (premium not available yet)', () => {
    const { room, host, last } = twoPlayers();
    room.configure(host.playerId, {
      topicIds: ['geo'],
      questionCount: 5,
      answerTimeSec: 10,
      videoEnabled: true,
    });
    expect(last('room:settings')?.settings.videoEnabled).toBe(false);
  });

  it('cannot start twice or configure during a game', async () => {
    const { room, host } = twoPlayers();
    await room.start(host.playerId);
    await expect(room.start(host.playerId)).rejects.toMatchObject({ code: 'WRONG_PHASE' });
    expect(() =>
      room.configure(host.playerId, {
        topicIds: ['sci'],
        questionCount: 5,
        answerTimeSec: 10,
        videoEnabled: false,
      }),
    ).toThrow(expect.objectContaining({ code: 'WRONG_PHASE' }));
  });
});

describe('game loop', () => {
  it('runs countdown → question → reveal → … → final, moving on when everyone continues', async () => {
    const { room, host, guest, last } = twoPlayers(5);
    await room.start(host.playerId);
    expect(room.currentPhase).toBe('countdown');
    expect(last('game:countdown')?.startsAt).toBe(Date.now() + COUNTDOWN_MS);
    expect(last('question:prepare')).toMatchObject({ audioUrl: null });

    vi.advanceTimersByTime(COUNTDOWN_MS);
    for (let i = 0; i < 5; i++) {
      expect(room.currentPhase).toBe('question');
      const q = last('question:start')!;
      expect(q).toMatchObject({ index: i, total: 5 });
      expect(q.endsAt - q.startsAt).toBe(10_000);
      // The correct answer never goes out before reveal.
      expect(q).not.toHaveProperty('correctIndex');

      toQuestionStart();
      room.submitAnswer(host.playerId, q.questionId, correctIndexOf(q));
      expect(room.currentPhase).toBe('question');
      room.submitAnswer(guest.playerId, q.questionId, (correctIndexOf(q) + 1) % 4);
      // Everyone answered → reveal immediately.
      expect(room.currentPhase).toBe('reveal');
      expect(last('question:reveal')).toMatchObject({
        correctIndex: correctIndexOf(q),
        answers: { [host.playerId]: { points: 100 }, [guest.playerId]: { points: 0 } },
        standings: [
          { playerId: host.playerId, score: 100 * (i + 1) },
          { playerId: guest.playerId },
        ],
      });

      // Reveal waits until every connected player taps "Продолжить".
      room.markReady(host.playerId);
      expect(last('game:ready')).toEqual({ playerId: host.playerId });
      expect(room.currentPhase).toBe('reveal');
      room.markReady(guest.playerId);
    }

    // The last "Продолжить" leads straight to the final.
    expect(room.currentPhase).toBe('final');
    const final = last('game:final')!;
    expect(final.winnerIds).toEqual([host.playerId]);
    expect(final.standings.map((s) => s.score)).toEqual([500, 0]);
  });

  it('scores by server time since startsAt and ends the question on timeout', async () => {
    const { room, host, last } = twoPlayers();
    await room.start(host.playerId);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const q = last('question:start')!;
    toQuestionStart();
    vi.advanceTimersByTime(5_000);
    room.submitAnswer(host.playerId, q.questionId, correctIndexOf(q));
    expect(room.currentPhase).toBe('question');

    vi.advanceTimersByTime(q.endsAt - Date.now() + 300);
    expect(room.currentPhase).toBe('reveal');
    const reveal = last('question:reveal')!;
    // 100 * (1 - 0.9 * 5 / 10) = 55
    expect(reveal.answers[host.playerId]!.points).toBe(55);
    // Players who didn't answer aren't listed.
    expect(Object.keys(reveal.answers)).toEqual([host.playerId]);
  });

  it('accepts one answer per player and rejects answers to other questions', async () => {
    const { room, host, last } = twoPlayers();
    await room.start(host.playerId);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const q = last('question:start')!;
    room.submitAnswer(host.playerId, q.questionId, 0);
    expect(() => room.submitAnswer(host.playerId, q.questionId, 1)).toThrow(
      expect.objectContaining({ code: 'ALREADY_ANSWERED' }),
    );
    expect(last('answer:received')).toEqual({ playerId: host.playerId });
    expect(() => room.submitAnswer(host.playerId, 'other', 1)).toThrow(
      expect.objectContaining({ code: 'WRONG_PHASE' }),
    );
  });

  it('rejects answers after the deadline', async () => {
    const { room, host, guest, last } = twoPlayers();
    await room.start(host.playerId);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const q = last('question:start')!;
    vi.advanceTimersByTime(q.endsAt - Date.now() + 300);
    expect(() => room.submitAnswer(guest.playerId, q.questionId, 0)).toThrow(
      expect.objectContaining({ code: 'WRONG_PHASE' }),
    );
  });

  it('restart returns to the lobby with scores reset and left players dropped', async () => {
    const { room, host, guest, last } = twoPlayers();
    room.join('Вова', 's3');
    await room.start(host.playerId);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    room.leave(guest.playerId);
    expect(room.snapshot(host.playerId).players.find((p) => p.id === guest.playerId)?.status).toBe(
      'left',
    );

    // Play to the end without answering.
    while (room.currentPhase !== 'final') vi.advanceTimersByTime(1_000);
    expect(() => room.restart(guest.playerId)).toThrow();
    room.restart(host.playerId);
    const state = last('room:state')!;
    expect(state.phase).toBe('lobby');
    expect(state.players.map((p) => p.nickname)).toEqual(['Аня', 'Вова']);
    expect(state.players.every((p) => p.score === 0)).toBe(true);
  });
});

describe('continue', () => {
  async function toReveal() {
    const ctx = twoPlayers();
    await ctx.room.start(ctx.host.playerId);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const q = ctx.last('question:start')!;
    ctx.room.submitAnswer(ctx.host.playerId, q.questionId, 0);
    ctx.room.submitAnswer(ctx.guest.playerId, q.questionId, 0);
    return { ...ctx, q };
  }

  it('moves on after 15 s even if someone never taps', async () => {
    const { room, host, last, q } = await toReveal();
    expect(last('question:reveal')?.continueBy).toBe(Date.now() + CONTINUE_TIMEOUT_MS);
    room.markReady(host.playerId);
    vi.advanceTimersByTime(CONTINUE_TIMEOUT_MS - 1);
    expect(room.currentPhase).toBe('reveal');
    vi.advanceTimersByTime(1);
    expect(room.currentPhase).toBe('question');
    expect(last('question:start')?.questionId).not.toBe(q.questionId);
  });

  it('does not wait for a disconnected player', async () => {
    const { room, host, guest } = await toReveal();
    room.markReady(host.playerId);
    room.disconnect(guest.playerId, 's-guest');
    expect(room.currentPhase).toBe('question');
  });

  it('sends the next question for preloading during the reveal', async () => {
    const { last, q } = await toReveal();
    expect(last('question:prepare')?.questionId).not.toBe(q.questionId);
  });

  it('is only allowed during the reveal, and counts once', async () => {
    const { room, host } = twoPlayers();
    expect(() => room.markReady(host.playerId)).toThrow(
      expect.objectContaining({ code: 'WRONG_PHASE' }),
    );
    const ctx = await toReveal();
    ctx.room.markReady(ctx.host.playerId);
    ctx.room.markReady(ctx.host.playerId);
    expect(ctx.count('game:ready')).toBe(1);
    expect(ctx.room.snapshot(ctx.guest.playerId).readyPlayerIds).toEqual([ctx.host.playerId]);
  });
});

describe('reconnect', () => {
  it('a disconnected player does not block the question and keeps points on rejoin', async () => {
    const { room, host, guest, last, sent } = twoPlayers();
    await room.start(host.playerId);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const q1 = last('question:start')!;
    toQuestionStart();
    room.submitAnswer(guest.playerId, q1.questionId, correctIndexOf(q1));
    room.submitAnswer(host.playerId, q1.questionId, correctIndexOf(q1));
    room.markReady(host.playerId);
    room.markReady(guest.playerId);

    // Guest's phone locks during question 2.
    const q2 = last('question:start')!;
    toQuestionStart();
    room.disconnect(guest.playerId, 's-guest');
    expect(last('room:playerUpdated')?.player).toMatchObject({
      id: guest.playerId,
      status: 'disconnected',
    });
    room.submitAnswer(host.playerId, q2.questionId, correctIndexOf(q2));
    expect(room.currentPhase).toBe('reveal');

    // Unlock within 60 s.
    vi.advanceTimersByTime(2_000);
    room.rejoin(guest.sessionToken, 's-guest-2');
    const state = sent.findLast((s) => s.event === 'room:state' && s.to === 's-guest-2')!
      .payload as ReturnType<Room['snapshot']>;
    expect(state.phase).toBe('reveal');
    expect(state.reveal?.questionId).toBe(q2.questionId);
    expect(state.players.find((p) => p.id === guest.playerId)).toMatchObject({
      status: 'connected',
      score: 100,
    });
  });

  it('rejoin mid-question restores the question and own answer, without the correct answer', async () => {
    const { room, host, guest } = twoPlayers();
    await room.start(host.playerId);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const q = room.snapshot(guest.playerId).question!;
    room.submitAnswer(guest.playerId, q.questionId, 2);
    room.disconnect(guest.playerId, 's-guest');
    room.rejoin(guest.sessionToken, 's-guest-2');
    const snap = room.snapshot(guest.playerId);
    expect(snap).toMatchObject({
      phase: 'question',
      myAnswer: 2,
      answeredPlayerIds: [guest.playerId],
      reveal: null,
    });
    expect(snap.question).not.toHaveProperty('correctIndex');
  });

  it('ignores a disconnect from a socket that was already replaced', () => {
    const { room, guest } = twoPlayers();
    room.rejoin(guest.sessionToken, 's-guest-2');
    room.disconnect(guest.playerId, 's-guest');
    expect(room.snapshot(guest.playerId).players.find((p) => p.id === guest.playerId)?.status).toBe(
      'connected',
    );
  });

  it('after 60 s the player is marked as left, stays on the scoreboard and cannot rejoin', async () => {
    const { room, host, guest } = twoPlayers();
    await room.start(host.playerId);
    room.disconnect(guest.playerId, 's-guest');
    vi.advanceTimersByTime(RECONNECT_GRACE_MS);
    const snap = room.snapshot(host.playerId);
    expect(snap.players.find((p) => p.id === guest.playerId)?.status).toBe('left');
    expect(snap.standings.map((s) => s.playerId)).toContain(guest.playerId);
    expect(() => room.rejoin(guest.sessionToken, 's-x')).toThrow(
      expect.objectContaining({ code: 'SESSION_EXPIRED' }),
    );
  });

  it('hands host over when the host does not come back', async () => {
    const { room, host, guest, last } = twoPlayers();
    await room.start(host.playerId);
    room.disconnect(host.playerId, 's-host');
    expect(room.currentHostId).toBe(host.playerId);
    vi.advanceTimersByTime(RECONNECT_GRACE_MS);
    expect(last('room:hostChanged')).toEqual({ playerId: guest.playerId });
  });

  it('deletes the room after 10 minutes empty, unless someone comes back', () => {
    const { room, host, guest, onExpired } = twoPlayers();
    room.disconnect(host.playerId, 's-host');
    room.disconnect(guest.playerId, 's-guest');
    vi.advanceTimersByTime(EMPTY_ROOM_TTL_MS / 2);
    expect(onExpired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(EMPTY_ROOM_TTL_MS);
    expect(onExpired).toHaveBeenCalledOnce();
  });

  it('cancels room expiry when a player rejoins', () => {
    const { room, host, guest, onExpired } = twoPlayers();
    room.disconnect(host.playerId, 's-host');
    room.leave(guest.playerId);
    room.rejoin(host.sessionToken, 's-host-2');
    vi.advanceTimersByTime(EMPTY_ROOM_TTL_MS * 2);
    expect(onExpired).not.toHaveBeenCalled();
  });
});
