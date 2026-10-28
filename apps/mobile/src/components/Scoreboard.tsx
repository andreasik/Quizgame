import type { RoomSnapshot } from '@quiz/shared';

import { Standings } from '@/components/Standings';
import { Muted, Screen, Title } from '@/components/ui';

export function Scoreboard({ room }: { room: RoomSnapshot }) {
  const q = room.question;
  return (
    <Screen scroll>
      <Title>Таблица</Title>
      {q && (
        <Muted>
          После {q.index + 1} из {q.total} вопросов · следующий скоро
        </Muted>
      )}
      <Standings standings={room.standings} me={room.me} />
    </Screen>
  );
}
