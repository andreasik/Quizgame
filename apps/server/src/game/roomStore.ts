import { randomInt } from 'node:crypto';

import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@quiz/shared';

import { Room, type RoomTransport } from './room';
import type { QuestionSource } from './questions';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++)
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return code;
}

/** Active rooms live in process memory (SPEC section 5). */
export class RoomStore {
  private readonly rooms = new Map<string, Room>();

  constructor(
    private readonly questions: QuestionSource,
    private readonly makeTransport: (code: string) => RoomTransport,
  ) {}

  create(): Room {
    let code = generateRoomCode();
    while (this.rooms.has(code)) code = generateRoomCode();
    const room = new Room(code, {
      transport: this.makeTransport(code),
      questions: this.questions,
      onExpired: () => this.delete(code),
    });
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  delete(code: string): void {
    this.rooms.get(code)?.dispose();
    this.rooms.delete(code);
  }

  get size(): number {
    return this.rooms.size;
  }

  dispose(): void {
    for (const code of [...this.rooms.keys()]) this.delete(code);
  }
}
