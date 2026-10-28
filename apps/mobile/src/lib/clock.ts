import { TIME_SYNC_SAMPLES } from '@quiz/shared';

import type { GameSocket } from './socket';

let offsetMs = 0;

/** Current server time estimate: `Date.now()` corrected by the measured clock offset. */
export function serverNow(): number {
  return Date.now() + offsetMs;
}

/** Converts a server timestamp to local `Date.now()` time. */
export function toLocalTime(serverTime: number): number {
  return serverTime - offsetMs;
}

/**
 * SPEC section 3: send TIME_SYNC_SAMPLES pings, take the median offset.
 * offset = serverTime − midpoint of the round trip.
 */
export async function syncClock(socket: GameSocket): Promise<number> {
  const samples: number[] = [];
  for (let i = 0; i < TIME_SYNC_SAMPLES; i++) {
    const sentAt = Date.now();
    try {
      const { serverTime } = await socket
        .timeout(2000)
        .emitWithAck('time:sync', { clientTime: sentAt });
      samples.push(serverTime - (sentAt + Date.now()) / 2);
    } catch {
      // Lost sample; keep the others.
    }
  }
  if (samples.length > 0) {
    samples.sort((a, b) => a - b);
    offsetMs = Math.round(samples[Math.floor(samples.length / 2)]!);
  }
  return offsetMs;
}
