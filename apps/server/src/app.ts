import {
  clientEventSchemas,
  ERROR_MESSAGES,
  type AckResult,
  type ClientEventName,
  type ClientToServerEvents,
  type ErrorCode,
  type ErrorPayload,
  type ServerToClientEvents,
} from '@quiz/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { Server } from 'socket.io';
import type { z } from 'zod';

import type { QuestionSource } from './game/questions';
import { GameError, type Room, type RoomTransport } from './game/room';
import { RoomStore } from './game/roomStore';
import { RateLimiter } from './rateLimit';

interface SocketData {
  roomCode?: string;
  playerId?: string;
}

export type IoServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export interface AppOptions extends FastifyServerOptions {
  questions: QuestionSource;
}

export function buildApp({ questions, ...fastifyOpts }: AppOptions) {
  const app = Fastify(fastifyOpts);

  // Expo web runs on a different origin (Metro dev server) in development.
  const io: IoServer = new Server(app.server, { cors: { origin: true } });

  const makeTransport = (code: string): RoomTransport => ({
    toRoom: (event, ...args) => io.to(code).emit(event, ...args),
    toSocket: (socketId, event, ...args) => io.to(socketId).emit(event, ...args),
    detach: (socketId) => {
      const s = io.sockets.sockets.get(socketId);
      if (!s) return;
      void s.leave(code);
      if (s.data.roomCode === code) s.data = {};
    },
  });
  const rooms = new RoomStore(questions, makeTransport);

  // Room code brute force protection (SPEC section 10).
  const joinLimiter = new RateLimiter(20, 60_000);
  const createLimiter = new RateLimiter(10, 60_000);

  app.get('/health', { logLevel: 'warn' }, async () => ({
    ok: true,
    serverTime: Date.now(),
    rooms: rooms.size,
  }));
  app.get('/topics', async () => ({ topics: await questions.listTopics() }));

  io.on('connection', (socket) => {
    app.log.info({ socketId: socket.id }, 'socket connected');
    const ip = socket.handshake.address;

    /** Validates the payload, runs the handler, acks `{ ok }` or `{ ok: false, error }`. */
    function handle<
      E extends Exclude<ClientEventName, 'system:ping' | 'time:sync'>,
      R extends object,
    >(event: E, fn: (payload: z.output<(typeof clientEventSchemas)[E]>) => R | Promise<R>) {
      // Socket.IO's typed `on` can't be narrowed over a generic event name.
      (socket.on as (ev: string, listener: (...args: unknown[]) => void) => void)(
        event,
        async (...args) => {
          const ack =
            typeof args.at(-1) === 'function' ? (args.at(-1) as (res: AckResult<R>) => void) : null;
          const reply = (error: ErrorPayload) =>
            ack ? ack({ ok: false, error }) : socket.emit('error', error);
          const fail = (code: ErrorCode) => reply({ code, message: ERROR_MESSAGES[code] });

          const parsed = clientEventSchemas[event].safeParse(args[0]);
          if (!parsed.success) {
            // Nickname issues carry a user-facing Russian message from the shared schema.
            const nicknameIssue = parsed.error.issues.find((i) => i.path[0] === 'nickname');
            return nicknameIssue
              ? reply({ code: 'NICKNAME_INVALID', message: nicknameIssue.message })
              : fail('BAD_REQUEST');
          }
          try {
            const result = await fn(parsed.data as z.output<(typeof clientEventSchemas)[E]>);
            ack?.({ ok: true, ...result });
          } catch (err) {
            if (err instanceof GameError) return fail(err.code);
            app.log.error({ err, event }, 'handler failed');
            fail('INTERNAL');
          }
        },
      );
    }

    function currentRoom(): { room: Room; playerId: string } {
      const { roomCode, playerId } = socket.data;
      const room = roomCode ? rooms.get(roomCode) : undefined;
      if (!room || !playerId) throw new GameError('NOT_IN_ROOM');
      return { room, playerId };
    }

    function attach(room: Room, playerId: string) {
      void socket.join(room.code);
      socket.data = { roomCode: room.code, playerId };
    }

    /** A socket is in at most one room; leaving the previous one on create/join. */
    function leaveCurrent() {
      const { roomCode, playerId } = socket.data;
      if (!roomCode || !playerId) return;
      rooms.get(roomCode)?.leave(playerId);
      void socket.leave(roomCode);
      socket.data = {};
    }

    socket.on('system:ping', (payload, ack) => {
      const parsed = clientEventSchemas['system:ping'].safeParse(payload);
      if (!parsed.success || typeof ack !== 'function') {
        socket.emit('error', { code: 'BAD_REQUEST', message: 'Invalid system:ping payload' });
        return;
      }
      ack({ message: 'pong', serverTime: Date.now() });
    });

    socket.on('time:sync', (payload, ack) => {
      const parsed = clientEventSchemas['time:sync'].safeParse(payload);
      if (!parsed.success || typeof ack !== 'function') {
        socket.emit('error', { code: 'BAD_REQUEST', message: ERROR_MESSAGES.BAD_REQUEST });
        return;
      }
      ack({ clientTime: parsed.data.clientTime, serverTime: Date.now() });
    });

    handle('room:create', ({ nickname }) => {
      if (!createLimiter.hit(ip)) throw new GameError('RATE_LIMITED');
      leaveCurrent();
      const room = rooms.create();
      // Attach before join() so the creator receives its own room:state.
      void socket.join(room.code);
      const { playerId, sessionToken } = room.join(nickname, socket.id);
      attach(room, playerId);
      return { roomCode: room.code, playerId, sessionToken };
    });

    handle('room:join', ({ roomCode, nickname }) => {
      if (!joinLimiter.hit(ip)) throw new GameError('RATE_LIMITED');
      const room = rooms.get(roomCode);
      if (!room) throw new GameError('ROOM_NOT_FOUND');
      leaveCurrent();
      void socket.join(room.code);
      try {
        const { playerId, sessionToken } = room.join(nickname, socket.id);
        attach(room, playerId);
        return { roomCode: room.code, playerId, sessionToken };
      } catch (err) {
        void socket.leave(room.code);
        throw err;
      }
    });

    handle('room:rejoin', ({ roomCode, sessionToken }) => {
      if (!joinLimiter.hit(ip)) throw new GameError('RATE_LIMITED');
      const room = rooms.get(roomCode);
      if (!room) throw new GameError('SESSION_EXPIRED');
      void socket.join(room.code);
      try {
        const { playerId } = room.rejoin(sessionToken, socket.id);
        attach(room, playerId);
        return { playerId };
      } catch (err) {
        void socket.leave(room.code);
        throw err;
      }
    });

    handle('room:leave', () => {
      currentRoom();
      leaveCurrent();
      return {};
    });

    handle('room:kick', ({ playerId: target }) => {
      const { room, playerId } = currentRoom();
      room.kick(playerId, target);
      return {};
    });

    handle('game:configure', (settings) => {
      const { room, playerId } = currentRoom();
      room.configure(playerId, settings);
      return {};
    });

    handle('game:start', async () => {
      const { room, playerId } = currentRoom();
      await room.start(playerId);
      return {};
    });

    handle('game:restart', () => {
      const { room, playerId } = currentRoom();
      room.restart(playerId);
      return {};
    });

    handle('game:continue', () => {
      const { room, playerId } = currentRoom();
      room.markReady(playerId);
      return {};
    });

    handle('answer:submit', ({ questionId, optionIndex }) => {
      const { room, playerId } = currentRoom();
      room.submitAnswer(playerId, questionId, optionIndex);
      return {};
    });

    socket.on('disconnect', (reason) => {
      app.log.info({ socketId: socket.id, reason }, 'socket disconnected');
      const { roomCode, playerId } = socket.data;
      if (roomCode && playerId) rooms.get(roomCode)?.disconnect(playerId, socket.id);
    });
  });

  // Fastify owns the HTTP server; just drop sockets so close() doesn't hang.
  app.addHook('preClose', async () => {
    rooms.dispose();
    io.disconnectSockets(true);
  });

  return { app, io, rooms };
}
