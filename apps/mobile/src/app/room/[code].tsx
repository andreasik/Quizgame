import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { router, useLocalSearchParams } from 'expo-router';

import { Countdown } from '@/components/Countdown';
import { Final } from '@/components/Final';
import { GameMenu } from '@/components/GameMenu';
import { JoinForm } from '@/components/JoinForm';
import { Lobby } from '@/components/Lobby';
import { QuestionView } from '@/components/QuestionView';
import { Button, Card, colors, Muted, Screen, styles as ui, Title } from '@/components/ui';
import { useGame } from '@/store/game';

export default function RoomScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const room = useGame((s) => s.room);
  const session = useGame((s) => s.session);
  const connection = useGame((s) => s.connection);
  const leaveRoom = useGame((s) => s.leaveRoom);

  const onLeave = () => {
    void leaveRoom();
    router.replace('/');
  };

  // Opened by link (or kicked / session expired): offer to join this room.
  if (!session) return <JoinThisRoom code={(code ?? '').toUpperCase()} />;

  if (!room) {
    return (
      <Screen>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Muted>{connection === 'connected' ? 'Входим в комнату…' : 'Переподключаемся…'}</Muted>
          <Button title="Выйти" variant="ghost" onPress={onLeave} />
        </View>
      </Screen>
    );
  }

  return (
    <View style={styles.fill}>
      {connection !== 'connected' && (
        <View style={styles.offline}>
          <Text style={styles.offlineText}>Нет связи, переподключаемся…</Text>
        </View>
      )}
      {room.phase === 'lobby' && <Lobby room={room} onLeave={onLeave} />}
      {room.phase === 'countdown' && <Countdown room={room} />}
      {(room.phase === 'question' || room.phase === 'reveal') && <QuestionView room={room} />}
      {room.phase === 'final' && <Final room={room} onLeave={onLeave} />}
      {(room.phase === 'countdown' || room.phase === 'question' || room.phase === 'reveal') && (
        <GameMenu onLeave={onLeave} />
      )}
    </View>
  );
}

function JoinThisRoom({ code }: { code: string }) {
  const savedNickname = useGame((s) => s.nickname);
  const notice = useGame((s) => s.notice);
  const [nickname, setNickname] = useState(savedNickname);

  return (
    <Screen scroll>
      <Title>Комната {code}</Title>
      {notice && <Text style={styles.notice}>{notice}</Text>}
      <Card>
        <Text style={ui.label}>Ваш ник</Text>
        <TextInput
          style={ui.input}
          value={nickname}
          onChangeText={setNickname}
          placeholder="Например, Маша"
          placeholderTextColor={colors.muted}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={20}
        />
        <JoinForm nickname={nickname} code={code} showCodeInput={false} />
      </Card>
      <Button title="На главную" variant="ghost" onPress={() => router.replace('/')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  offline: {
    backgroundColor: colors.warning,
    paddingTop: 50,
    paddingBottom: 8,
    alignItems: 'center',
  },
  offlineText: { color: '#fff', fontWeight: '600' },
  notice: { fontSize: 16, color: colors.warning },
});
