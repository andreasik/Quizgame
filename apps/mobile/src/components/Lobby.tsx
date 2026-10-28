import type { RoomSnapshot } from '@quiz/shared';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GameSettingsPanel } from '@/components/GameSettingsPanel';
import { Button, Card, colors, ErrorText, Muted, Screen, styles as ui } from '@/components/ui';
import { useGame } from '@/store/game';

export function Lobby({ room, onLeave }: { room: RoomSnapshot; onLeave: () => void }) {
  const startGame = useGame((s) => s.startGame);
  const kick = useGame((s) => s.kick);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isHost = room.me === room.hostId;
  const host = room.players.find((p) => p.id === room.hostId);

  const onStart = async () => {
    setBusy(true);
    setError(await startGame());
    setBusy(false);
  };

  return (
    <Screen scroll>
      <View style={styles.codeBlock}>
        <Muted>Код комнаты</Muted>
        <Text style={styles.code} selectable>
          {room.code}
        </Text>
        <Muted>Друзья вводят этот код на главном экране</Muted>
      </View>

      <Card>
        <Text style={ui.label}>Игроки · {room.players.length}</Text>
        {room.players.map((p) => (
          <View key={p.id} style={styles.player}>
            <View
              style={[
                styles.dot,
                { backgroundColor: p.status === 'connected' ? colors.correct : colors.border },
              ]}
            />
            <Text style={styles.playerName}>
              {p.nickname}
              {p.id === room.me && ' (вы)'}
            </Text>
            {p.id === room.hostId && <Text style={styles.badge}>ведущий</Text>}
            {isHost && p.id !== room.me && (
              <Pressable onPress={() => void kick(p.id)} hitSlop={8}>
                <Text style={styles.kick}>Удалить</Text>
              </Pressable>
            )}
          </View>
        ))}
      </Card>

      <GameSettingsPanel settings={room.settings} editable={isHost} />

      {isHost ? (
        <>
          <Button
            title="Начать игру"
            onPress={onStart}
            loading={busy}
            disabled={room.settings.topicIds.length === 0}
          />
          {room.settings.topicIds.length === 0 && <Muted>Выберите хотя бы одну тему</Muted>}
        </>
      ) : (
        <Muted>Ждём, пока {host?.nickname ?? 'ведущий'} начнёт игру…</Muted>
      )}
      <ErrorText>{error}</ErrorText>
      <Button title="Выйти из комнаты" variant="ghost" onPress={onLeave} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  codeBlock: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  code: { fontSize: 44, fontWeight: '800', letterSpacing: 6, color: colors.text },
  player: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  playerName: { fontSize: 17, color: colors.text, flex: 1 },
  badge: {
    fontSize: 12,
    color: colors.primary,
    backgroundColor: colors.selected,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  kick: { fontSize: 14, color: colors.wrong },
});
