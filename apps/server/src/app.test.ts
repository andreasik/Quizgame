import type { AddressInfo } from 'node:net';

import type { ClientToServerEvents, ServerToClientEvents } from '@quiz/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from './app';
import { makeSource } from './test/fixtures';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

describe('socket.io', () => {
  const { app } = buildApp({ questions: makeSource() });
  let url = '';
  const clients: Client[] = [];

  async function newClient(): Promise<Client> {
    const c: Client = connect(url, { transports: ['websocket'], forceNew: true });
    clients.push(c);
    await new Promise<void>((resolve) => c.once('connect', resolve));
    return c;
  }

  function next<E extends keyof ServerToClientEvents>(c: Client, event: E) {
    return new Promise<Parameters<ServerToClientEvents[E]>[0]>((resolve) => {
      // Socket.IO's typed `once` can't be narrowed over a generic event name.
      (c.once as (ev: string, fn: (payload: never) => void) => void)(event, resolve);
    });
  }

  beforeAll(async () => {
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    for (const c of clients) c.disconnect();
    await app.close();
  });

  it('answers system:ping with pong', async () => {
    const client = await newClient();
    const before = Date.now();
    const res = await client.timeout(2000).emitWithAck('system:ping', { clientTime: before });
    expect(res.message).toBe('pong');
    expect(res.serverTime).toBeGreaterThanOrEqual(before);
  });

  it('emits error on invalid payload', async () => {
    const client = await newClient();
    const error = next(client, 'error');
    // @ts-expect-error deliberately invalid payload
    client.emit('system:ping', { clientTime: 'nope' }, () => {});
    await expect(error).resolves.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('answers time:sync with server time', async () => {
    const client = await newClient();
    const res = await client.timeout(2000).emitWithAck('time:sync', { clientTime: 123 });
    expect(res).toMatchObject({ clientTime: 123 });
    expect(Math.abs(res.serverTime - Date.now())).toBeLessThan(1000);
  });

  it('returns a Russian message for an invalid nickname', async () => {
    const client = await newClient();
    const res = await client.timeout(2000).emitWithAck('room:create', { nickname: 'A' });
    expect(res).toMatchObject({ ok: false, error: { code: 'NICKNAME_INVALID' } });
    if (!res.ok) expect(res.error.message).toMatch(/коротк/);
  });

  it('rejects unknown room codes', async () => {
    const client = await newClient();
    const res = await client
      .timeout(2000)
      .emitWithAck('room:join', { roomCode: 'ZZZZZZ', nickname: 'Боря' });
    expect(res).toMatchObject({ ok: false, error: { code: 'ROOM_NOT_FOUND' } });
  });

  it('plays a question with two clients and survives a reconnect', async () => {
    const host = await newClient();
    const guest = await newClient();

    const hostState = next(host, 'room:state');
    const created = await host.timeout(2000).emitWithAck('room:create', { nickname: 'Аня' });
    if (!created.ok) throw new Error(created.error.message);
    expect(created.roomCode).toMatch(/^[A-Z2-9]{6}$/);
    expect((await hostState).hostId).toBe(created.playerId);

    const joinedEvent = next(host, 'room:playerJoined');
    const joined = await guest
      .timeout(2000)
      .emitWithAck('room:join', { roomCode: created.roomCode.toLowerCase(), nickname: 'Боря' });
    if (!joined.ok) throw new Error(joined.error.message);
    expect((await joinedEvent).player.nickname).toBe('Боря');

    // Guest isn't host.
    const guestStart = await guest.timeout(2000).emitWithAck('game:start', {});
    expect(guestStart).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });

    const settings = next(guest, 'room:settings');
    await host.timeout(2000).emitWithAck('game:configure', {
      topicIds: ['geo'],
      questionCount: 5,
      answerTimeSec: 10,
      videoEnabled: false,
    });
    expect((await settings).settings.topicIds).toEqual(['geo']);

    const countdown = next(guest, 'game:countdown');
    const questionStart = next(guest, 'question:start');
    expect(await host.timeout(2000).emitWithAck('game:start', {})).toEqual({ ok: true });
    await countdown;
    const q = await questionStart;
    expect(q).not.toHaveProperty('correctIndex');

    // Guest drops and comes back on a new socket.
    guest.disconnect();
    const guest2 = await newClient();
    const rejoinState = next(guest2, 'room:state');
    const rejoined = await guest2.timeout(2000).emitWithAck('room:rejoin', {
      roomCode: created.roomCode,
      sessionToken: joined.sessionToken,
    });
    expect(rejoined).toEqual({ ok: true, playerId: joined.playerId });
    expect((await rejoinState).question?.questionId).toBe(q.questionId);

    const reveal = next(guest2, 'question:reveal');
    await host.timeout(2000).emitWithAck('answer:submit', {
      questionId: q.questionId,
      optionIndex: q.options.indexOf('A'),
    });
    await guest2
      .timeout(2000)
      .emitWithAck('answer:submit', { questionId: q.questionId, optionIndex: 0 });
    const r = await reveal;
    expect(r.correctIndex).toBe(q.options.indexOf('A'));
    expect(r.answers[created.playerId]!.points).toBeGreaterThanOrEqual(500);
  });
});

describe('http', () => {
  it('GET /health', async () => {
    const { app } = buildApp({ questions: makeSource() });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
    await app.close();
  });

  it('GET /topics', async () => {
    const { app } = buildApp({ questions: makeSource() });
    const res = await app.inject({ method: 'GET', url: '/topics' });
    expect(res.json().topics).toHaveLength(2);
    await app.close();
  });
});
