import type { RoomSnapshot } from '@quiz/shared';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Standings } from '@/components/Standings';
import { Button, colors, ErrorText, Muted, Screen, Title } from '@/components/ui';
import { useGame } from '@/store/game';

export function Final({ room, onLeave }: { room: RoomSnapshot; onLeave: () => void }) {
  const restartGame = useGame((s) => s.restartGame);
  const [error, setError] = useState<string | null>(null);
  const isHost = room.me === room.hostId;
  const winners = room.standings.filter((s) => room.winnerIds.includes(s.playerId));
  const iWon = room.winnerIds.includes(room.me);

  return (
    <Screen scroll>
      <View style={styles.hero}>
        <Text style={styles.trophy}>{iWon ? '🏆' : '🎉'}</Text>
        <Title>Игра окончена</Title>
        <Text style={styles.winner}>
          {winners.length === 0 && 'Никто не набрал очков'}
          {winners.length === 1 && `Победитель: ${winners[0]!.nickname}`}
          {winners.length > 1 && `Победители: ${winners.map((w) => w.nickname).join(', ')}`}
        </Text>
      </View>
      <Standings standings={room.standings} me={room.me} />
      {isHost ? (
        <Button title="Играть ещё" onPress={async () => setError(await restartGame())} />
      ) : (
        <Muted>Ведущий может начать новую игру</Muted>
      )}
      <ErrorText>{error}</ErrorText>
      <Button title="Выйти из комнаты" variant="ghost" onPress={onLeave} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, marginTop: 12 },
  trophy: { fontSize: 72 },
  winner: { fontSize: 18, color: colors.text, textAlign: 'center' },
});
