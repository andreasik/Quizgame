import type { ClientToServerEvents, ServerToClientEvents } from '@quiz/shared';
import { io, type Socket } from 'socket.io-client';

export const SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? 'http://localhost:3000';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

// Single app-wide connection. WebSocket only: long-polling is flaky on React Native.
export const socket: GameSocket = io(SERVER_URL, {
  transports: ['websocket'],
  autoConnect: false,
});
