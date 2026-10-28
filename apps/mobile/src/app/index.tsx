import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { router } from 'expo-router';

import { JoinForm } from '@/components/JoinForm';
import {
  Button,
  Card,
  colors,
  ErrorText,
  Muted,
  Screen,
  styles as ui,
  Title,
} from '@/components/ui';
import { useGame } from '@/store/game';

export default function StartScreen() {
  const room = useGame((s) => s.room);

  // Navigate once the server confirmed the room (create, join or rejoin after refresh).
  useEffect(() => {
    if (room) router.replace({ pathname: '/room/[code]', params: { code: room.code } });
  }, [room]);

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Title>Квиз-комнаты</Title>
        <Muted>Викторина с друзьями: создайте комнату и позовите всех по коду.</Muted>
      </View>
      <StartForm />
    </Screen>
  );
}

function StartForm() {
  const savedNickname = useGame((s) => s.nickname);
  const createRoom = useGame((s) => s.createRoom);
  const connection = useGame((s) => s.connection);
  const notice = useGame((s) => s.notice);
  const clearNotice = useGame((s) => s.clearNotice);
  const [nickname, setNickname] = useState(savedNickname);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onCreate = async () => {
    clearNotice();
    setBusy(true);
    setError(await createRoom(nickname));
    setBusy(false);
  };

  return (
    <>
      {notice && (
        <Card>
          <Text style={styles.notice}>{notice}</Text>
        </Card>
      )}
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
          returnKeyType="done"
        />
        <Button
          title="Создать комнату"
          onPress={onCreate}
          loading={busy}
          disabled={connection !== 'connected'}
        />
        <ErrorText>{error}</ErrorText>
      </Card>

      <Card>
        <Text style={ui.label}>Есть код комнаты?</Text>
        <JoinForm nickname={nickname} code={code} onCodeChange={setCode} />
      </Card>

      {connection !== 'connected' && <Muted>Подключаемся к серверу…</Muted>}
    </>
  );
}

const styles = StyleSheet.create({
  header: { gap: 8, marginTop: 24, marginBottom: 8 },
  notice: { fontSize: 16, color: colors.warning },
});
